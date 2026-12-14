package Goo

import System
import System.Collections.Generic
import System.Text

/// Defines displayed text and an optional inline Style for one text part.
/// Goo freezes the Style when the containing Text is returned from Build.
public struct TextSpan : IEquatable[TextSpan] {
  private let text string?
  private let style Style?

  /// Gets the displayed text (never nil).
  public prop Text string { get -> text ?? "" }
  /// Gets the optional inline style applied to this span.
  public prop Style Style? { get -> style }

  /// Initializes a text span with text and an optional inline style.
  public init(text string?, style Style? = nil) {
    this.text = text ?? ""
    this.style = style
  }

  /// Reports whether this span equals another.
  public func Equals(other TextSpan) bool ->
    String.Equals(Text, other.Text, StringComparison.Ordinal) && Object.Equals(style, other.style)

  /// Reports whether this span equals another object.
  public override func Equals(obj object?) bool -> if obj is TextSpan other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Text, style)

  /// Converts plain text to an unstyled text span.
  public func operator implicit(value string?) TextSpan -> TextSpan(value, nil)
}

/// Reports whether two text spans are equal.
public func (left TextSpan) operator == (right TextSpan) bool -> left.Equals(right)

/// Reports whether two text spans differ.
public func (left TextSpan) operator != (right TextSpan) bool -> !left.Equals(right)

/// Defines a text element.
public class Text : Element {
  private var declarationContent string
  private var declarationSelectable bool
  internal var SvgTextMode uint8

  internal override func coreBlob() { }

  /// Gets or sets the displayed text.
  public prop Content string {
    get -> declarationContent
    set {
      CheckMutable()
      declarationContent = value ?? ""
    }
  }

  /// Gets or sets whether the text supports selection and copy without editing or a caret.
  public prop Selectable bool {
    get -> declarationSelectable
    set {
      CheckMutable()
      declarationSelectable = value
    }
  }

  /// Gets or sets how overflowing static text is trimmed.
  public prop TextTrimming TextTrimming? {
    get -> if let o = styleStorage.GetEnumOrdinal(StyleField.TextTrimming) { TextTrimming(o) } else { nil }
    set {
      styleStorage.SetEnum(StyleField.TextTrimming, if let v = value { int32(v) } else { nil }, int32(TextTrimming.Fade), "TextTrimming")
      onEntriesMutated()
    }
  }
  /// Gets or sets the maximum visual lines in static Text.
  public prop TextMaxLines int32? { get -> styleStorage.GetInt32(StyleField.TextMaxLines); set {
    styleStorage.SetTextMaxLines(value)
    onEntriesMutated()
  } }
  /// Gets or sets the selection highlight color for text elements.
  public prop SelectionColor Color? { get -> styleStorage.GetColor(StyleField.SelectionColor); set {
    styleStorage.SetColor(StyleField.SelectionColor, value)
    onEntriesMutated()
  } }

  /// Gets or sets ordered passive inline styles in UTF-16 source offsets.
  /// A cluster uses the style at its logical start. Later ranges override earlier fields.
  /// Goo freezes each range Style when this Text is returned from Build.
  public prop StyleRanges IReadOnlyList[TextStyleRange] {
    get -> PassiveTextRangeBlobs.Read(this)
    set {
      CheckMutable()
      PassiveTextRangeBlobs.Write(this, value)
    }
  }

  internal prop StyleRangeValues []?TextStyleRange {
    get -> HasPassiveTextRanges ? PassiveTextRangeBlobs.Values(this) : nil
  }

  /// Initializes a text element with empty content.
  public init() : base(BlobKind.Text) {
    declarationContent = ""
  }

  /// Initializes a text element with the displayed content.
  public init(content string?) : base(BlobKind.Text) {
    declarationContent = content ?? ""
  }

  /// Initializes text by concatenating plain and styled spans.
  public init(spans ...TextSpan) : base(BlobKind.Text) {
    declarationContent = ""
    initFromSpans(spans)
  }

  /// Initializes text by concatenating plain and styled spans from a list.
  public init(spans IReadOnlyList[TextSpan]) : base(BlobKind.Text) {
    if spans == nil { throw ArgumentNullException("spans") }
    declarationContent = ""
    initFromSpans(spans)
  }

  private func initFromSpans(spans IReadOnlyList[TextSpan]) {
    let content = StringBuilder()
    var count = 0
    for i in 0 ... spans.Count {
      let span = spans[i]
      content.Append(span.Text)
      if span.Style != nil { count++ }
    }
    declarationContent = content.ToString()
    if count == 0 { return }
    let ranges = [count]TextStyleRange
    var index = 0
    var offset = 0
    for i in 0 ... spans.Count {
      let span = spans[i]
      let text = span.Text
      if let style = span.Style {
        ranges[index] = TextStyleRange(TextRange(offset, text.Length), style)
        index++
      }
      offset += text.Length
    }
    StyleRanges = ranges
  }
}
