package Goo

import System
import System.Collections.Generic
import System.Runtime.CompilerServices
import System.Text
import System.Threading.Tasks

/// Defines displayed text, an optional inline Style, and an optional click callback for one text part.
/// Goo freezes the Style when the containing Text is returned from Build.
public struct TextSpan : IEquatable[TextSpan] {
  private var text string?
  private var style Style?
  private var onClick Action?
  private var onClickAsync Func[Task]?

  /// Gets or initializes the displayed text (never nil).
  public prop Text string { get -> text ?? ""; init -> text = value ?? "" }
  /// Gets or initializes the optional inline style applied to this span.
  public prop Style Style? { get -> style; init -> style = value }
  /// Gets or initializes the optional click handler invoked when this span is clicked or activated via keyboard.
  public prop OnClick Action? { get -> onClick; init -> onClick = value }
  /// Gets or initializes the optional asynchronous click handler invoked when this span is clicked or activated via keyboard.
  public prop OnClickAsync Func[Task]? { get -> onClickAsync; init -> onClickAsync = value }

  /// Initializes a text span with text, an optional inline style, and an optional click handler.
  public init(text string?, style Style? = nil, onClick Action? = nil) {
    this.text = text ?? ""
    this.style = style
    this.onClick = onClick
    this.onClickAsync = nil
  }

  /// Initializes a text span with text, an optional inline style, and an optional asynchronous click handler.
  public init(text string?, style Style?, onClickAsync Func[Task]?) {
    this.text = text ?? ""
    this.style = style
    this.onClick = nil
    this.onClickAsync = onClickAsync
  }

  /// Reports whether this span equals another.
  public func Equals(other TextSpan) bool ->
    String.Equals(Text, other.Text, StringComparison.Ordinal)
      && Object.Equals(style, other.style)
      && Object.Equals(onClick, other.onClick)
      && Object.Equals(onClickAsync, other.onClickAsync)

  /// Reports whether this span equals another object.
  public override func Equals(obj object?) bool -> if obj is TextSpan other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Text, style, onClick, onClickAsync)

  /// Converts plain text to an unstyled text span.
  public func operator implicit(value string?) TextSpan -> TextSpan(value, style: nil, onClick: nil)
}

/// Reports whether two text spans are equal.
public func (left TextSpan) operator == (right TextSpan) bool -> left.Equals(right)

/// Reports whether two text spans differ.
public func (left TextSpan) operator != (right TextSpan) bool -> !left.Equals(right)

/// Defines a text element.
public class Text : Element {
  shared {
    /// Measures text in layout units without a Window or mounted nodes.
    /// Reads FontFamily, Language, FontSize, FontWeight, FontStyle, LetterSpacing, LineHeight,
    /// TextTransform, TextWrap, TextTrimming, TextMaxLines, and Direction from style.
    /// @param text The text to measure.
    /// @param style Optional text style declarations. Uses Goo defaults when nil.
    /// @param maxWidth Optional maximum wrapping width in layout units.
    /// @returns The measured width and height in layout units.
    public func Measure(text string, style Style? = nil, maxWidth float64? = nil) LayoutSize ->
      TextLayouts.MeasureStandalone(text, style, maxWidth)
  }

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

  internal prop LinkSpans []?TextLinkSpan {
    get -> Rare?.TextLinks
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
    if !Object.ReferenceEquals(spans, nil) { initFromSpanSlice(spans.AsSpan()) }
  }

  /// Initializes text by concatenating plain and styled spans from a span without array allocation.
  /// @param spans The ordered text spans.
  public init(@ParamCollection spans ReadOnlySpan[TextSpan]) : base(BlobKind.Text) {
    declarationContent = ""
    initFromSpanSlice(spans)
  }

  /// Initializes text by concatenating plain and styled spans from a list.
  public init(spans IReadOnlyList[TextSpan]) : base(BlobKind.Text) {
    if spans == nil { throw ArgumentNullException("spans") }
    declarationContent = ""
    initFromSpans(spans)
  }

  private func initFromSpanSlice(spans ReadOnlySpan[TextSpan]) {
    let content = StringBuilder()
    var styleCount = 0
    var linkCount = 0
    for i in 0 ... spans.Length {
      let span = spans[i]
      content.Append(span.Text)
      if span.Style != nil { styleCount++ }
      if (span.OnClick != nil || span.OnClickAsync != nil) && span.Text.Length > 0 { linkCount++ }
    }
    declarationContent = content.ToString()
    if styleCount == 0 && linkCount == 0 { return }
    let ranges []?TextStyleRange = if styleCount > 0 { [styleCount]TextStyleRange } else { nil }
    let links []?TextLinkSpan = if linkCount > 0 { [linkCount]TextLinkSpan } else { nil }
    var styleIndex = 0
    var linkIndex = 0
    var offset = 0
    for i in 0 ... spans.Length {
      let span = spans[i]
      let text = span.Text
      if let style = span.Style, let styleArr = ranges {
        styleArr[styleIndex] = TextStyleRange(TextRange(offset, text.Length), style)
        styleIndex++
      }
      if text.Length > 0 && (span.OnClick != nil || span.OnClickAsync != nil) {
        if let linkArr = links {
          linkArr[linkIndex] = TextLinkSpan(TextRange(offset, text.Length), span.OnClick, span.OnClickAsync)
          linkIndex++
        }
      }
      offset += text.Length
    }
    if let styleArr = ranges { StyleRanges = styleArr }
    if let linkArr = links { EnsureRare().TextLinks = linkArr }
  }

  private func initFromSpans(spans IReadOnlyList[TextSpan]) {
    let content = StringBuilder()
    var styleCount = 0
    var linkCount = 0
    for i in 0 ... spans.Count {
      let span = spans[i]
      content.Append(span.Text)
      if span.Style != nil { styleCount++ }
      if (span.OnClick != nil || span.OnClickAsync != nil) && span.Text.Length > 0 { linkCount++ }
    }
    declarationContent = content.ToString()
    if styleCount == 0 && linkCount == 0 { return }
    let ranges []?TextStyleRange = if styleCount > 0 { [styleCount]TextStyleRange } else { nil }
    let links []?TextLinkSpan = if linkCount > 0 { [linkCount]TextLinkSpan } else { nil }
    var styleIndex = 0
    var linkIndex = 0
    var offset = 0
    for i in 0 ... spans.Count {
      let span = spans[i]
      let text = span.Text
      if let style = span.Style, let styleArr = ranges {
        styleArr[styleIndex] = TextStyleRange(TextRange(offset, text.Length), style)
        styleIndex++
      }
      if text.Length > 0 && (span.OnClick != nil || span.OnClickAsync != nil) {
        if let linkArr = links {
          linkArr[linkIndex] = TextLinkSpan(TextRange(offset, text.Length), span.OnClick, span.OnClickAsync)
          linkIndex++
        }
      }
      offset += text.Length
    }
    if let styleArr = ranges { StyleRanges = styleArr }
    if let linkArr = links { EnsureRare().TextLinks = linkArr }
  }
}
