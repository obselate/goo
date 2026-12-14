package Goo

import System
import System.Collections.Generic

/// Specifies a UTF-16 range with a Start offset and Length.
public data struct TextRange(Start int32, Length int32) {
  /// Gets the exclusive UTF-16 end offset (Start plus Length).
  public prop End int32 { get -> Start + Length }
}

/// Specifies one ordered Text Style over a Range in source UTF-16 offsets, with an optional stable Key.
/// Later overlapping ranges override earlier fields. Use Text.TextTransform for transformations.
public struct TextStyleRange : IEquatable[TextStyleRange] {
  /// Gets or initializes the optional stable style key used by TextPresentationLayer and RichTextFragment.
  public prop Key string? { get; init; }
  /// Gets or initializes the UTF-16 text range.
  public prop Range TextRange { get; init; }
  /// Gets or initializes the inline text style declaration.
  public prop Style Style { get; init; }

  /// Creates a text style range.
  public init(textRange TextRange, style Style, key string? = nil) {
    Range = textRange
    Style = style
    Key = key
  }

  /// Creates a text style range from a start offset, length, and style.
  /// @param start The UTF-16 start offset.
  /// @param length The UTF-16 range length.
  /// @param style The inline text style declaration.
  /// @param key Optional stable key for keyed presentation layers.
  public init(start int32, length int32, style Style, key string? = nil) {
    Range = TextRange(start, length)
    Style = style
    Key = key
  }

  /// Creates a keyed text style range.
  public init(key string, textRange TextRange, style Style) {
    Key = key
    Range = textRange
    Style = style
  }

  /// Creates a keyed text style range from a start offset, length, and style.
  public init(key string, start int32, length int32, style Style) {
    Key = key
    Range = TextRange(start, length)
    Style = style
  }

  /// Reports whether this style range equals another.
  public func Equals(other TextStyleRange) bool ->
    String.Equals(Key, other.Key, StringComparison.Ordinal) && Range == other.Range && Object.Equals(Style, other.Style)

  /// Reports whether this style range equals another object.
  public override func Equals(obj object?) bool -> if obj is TextStyleRange other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Key, Range, Style)
}

/// Reports whether two text style ranges are equal.
public func (left TextStyleRange) operator == (right TextStyleRange) bool -> left.Equals(right)

/// Reports whether two text style ranges differ.
public func (left TextStyleRange) operator != (right TextStyleRange) bool -> !left.Equals(right)

/// Specifies a caret position with an Offset and Affinity.
public struct TextPosition : IEquatable[TextPosition] {
  /// Gets or initializes the UTF-16 offset.
  public prop Offset int32 { get; init; }
  /// Gets or initializes the caret affinity.
  public prop Affinity TextAffinity { get; init; }

  /// Initializes a caret position.
  public init(offset int32, affinity TextAffinity = TextAffinity.Downstream) {
    Offset = offset
    Affinity = affinity
  }

  /// Converts a UTF-16 offset to a downstream text position.
  public func operator implicit(value int32) TextPosition -> TextPosition(value)

  /// Reports whether this text position equals another.
  public func Equals(other TextPosition) bool -> Offset == other.Offset && Affinity == other.Affinity

  /// Reports whether this text position equals another object.
  public override func Equals(obj object?) bool -> if obj is TextPosition other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Offset, int32(Affinity))
}

/// Reports whether two text positions are equal.
public func (left TextPosition) operator == (right TextPosition) bool -> left.Equals(right)

/// Reports whether two text positions differ.
public func (left TextPosition) operator != (right TextPosition) bool -> !left.Equals(right)

/// Specifies an Anchor and Active position for one text selection.
public struct TextSelection : IEquatable[TextSelection] {
  /// Gets or initializes the anchor position.
  public prop Anchor TextPosition { get; init; }
  /// Gets or initializes the active caret position.
  public prop Active TextPosition { get; init; }

  /// Initializes a text selection.
  public init(anchor TextPosition, active TextPosition) {
    Anchor = anchor
    Active = active
  }

  /// Reports whether this selection equals another.
  public func Equals(other TextSelection) bool -> Anchor == other.Anchor && Active == other.Active

  /// Reports whether this selection equals another object.
  public override func Equals(obj object?) bool -> if obj is TextSelection other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Anchor, Active)
}

/// Reports whether two text selections are equal.
public func (left TextSelection) operator == (right TextSelection) bool -> left.Equals(right)

/// Reports whether two text selections differ.
public func (left TextSelection) operator != (right TextSelection) bool -> !left.Equals(right)

/// Specifies one replacement with a Range and InsertedText.
public struct TextChange : IEquatable[TextChange] {
  private var insertedText string?
  /// Gets or initializes the replaced UTF-16 range.
  public prop Range TextRange { get; init; }
  /// Gets or initializes the inserted replacement text.
  public prop InsertedText string { get -> insertedText ?? ""; init -> insertedText = value }

  /// Initializes a text replacement change.
  public init(textRange TextRange, insertedText string) {
    Range = textRange
    this.insertedText = insertedText
  }

  /// Reports whether this change equals another.
  public func Equals(other TextChange) bool ->
    Range == other.Range && String.Equals(InsertedText, other.InsertedText, StringComparison.Ordinal)

  /// Reports whether this change equals another object.
  public override func Equals(obj object?) bool -> if obj is TextChange other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Range, InsertedText)
}

/// Reports whether two text changes are equal.
public func (left TextChange) operator == (right TextChange) bool -> left.Equals(right)

/// Reports whether two text changes differ.
public func (left TextChange) operator != (right TextChange) bool -> !left.Equals(right)

/// Describes a transaction with BeforeVersion, AfterVersion, and Changes.
public struct TextDocumentChange : IEquatable[TextDocumentChange] {
  /// Gets or initializes the document version before the transaction.
  public prop BeforeVersion int64 { get; init; }
  /// Gets or initializes the document version after the transaction.
  public prop AfterVersion int64 { get; init; }
  /// Gets or initializes the ordered text replacements in the transaction.
  public prop Changes IReadOnlyList[TextChange] { get; init; }

  /// Initializes a document change transaction.
  public init(beforeVersion int64, afterVersion int64, changes IReadOnlyList[TextChange]) {
    BeforeVersion = beforeVersion
    AfterVersion = afterVersion
    Changes = changes
  }

  /// Reports whether this transaction equals another.
  public func Equals(other TextDocumentChange) bool ->
    BeforeVersion == other.BeforeVersion && AfterVersion == other.AfterVersion && Object.Equals(Changes, other.Changes)

  /// Reports whether this transaction equals another object.
  public override func Equals(obj object?) bool -> if obj is TextDocumentChange other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(BeforeVersion, AfterVersion, Changes)
}

/// Reports whether two text document changes are equal.
public func (left TextDocumentChange) operator == (right TextDocumentChange) bool -> left.Equals(right)

/// Reports whether two text document changes differ.
public func (left TextDocumentChange) operator != (right TextDocumentChange) bool -> !left.Equals(right)

internal func freezeTextChanges(values []TextChange) IReadOnlyList[TextChange] -> Array.AsReadOnly(values)
