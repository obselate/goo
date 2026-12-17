package Goo

import System

/// Defines an editable single-line text element.
/// When Value is non-null, the entry is controlled and always reflects Value.
/// When Value is nil, the entry is uncontrolled and manages its own buffer starting from DefaultValue.
public class TextEntry : Element {
  private var readOnly bool
  private var placeholder string = ""
  private var password bool
  private var inputOpts TextInputOptions?
  private var onChange Action[string]?
  private var onSubmit Action[string]?
  private var val string?
  private var defVal string?

  internal override func coreBlob() { }

  /// Gets or sets the controlled text value. When nil, the entry is uncontrolled.
  public prop Value string? { get -> val set -> setMut(&val, value) }
  /// Gets or sets the initial text value used when mounting an uncontrolled entry (Value == nil).
  public prop DefaultValue string? { get -> defVal set -> setMut(&defVal, value) }
  /// Gets or sets whether editing commands are disabled.
  public prop ReadOnly bool { get -> readOnly set -> setMut(&readOnly, value) }
  /// Gets or sets the placeholder shown for an empty value.
  public prop Placeholder string { get -> placeholder set -> setMut(&placeholder, value ?? "") }
  /// Gets or sets whether the value is presented as protected text.
  public prop Password bool { get -> password set -> setMut(&password, value) }
  /// Gets or sets optional software keyboard and autofill hints.
  public prop InputOptions TextInputOptions? { get -> inputOpts set -> setMut(&inputOpts, value) }
  /// Gets or sets the callback that receives each edited value.
  public prop OnChange Action[string]? { get -> onChange set -> setMut(&onChange, value) }
  /// Gets or sets the callback that receives the submitted value.
  public prop OnSubmit Action[string]? { get -> onSubmit set -> setMut(&onSubmit, value) }
  /// Gets or sets the selection highlight color for text elements.
  public prop SelectionColor Color? { get -> getColor(StyleField.SelectionColor) set -> setColor(StyleField.SelectionColor, value) }
  /// Gets or sets the placeholder text color.
  public prop PlaceholderColor Color? { get -> getColor(StyleField.PlaceholderColor) set -> setColor(StyleField.PlaceholderColor, value) }
  /// Gets or sets the caret color.
  public prop CaretColor Color? { get -> getColor(StyleField.CaretColor) set -> setColor(StyleField.CaretColor, value) }

  /// Initializes an uncontrolled empty text entry.
  public init() : base(BlobKind.TextEntry) { Focusable = true }

  /// Initializes a text entry with a value and optional change callback.
  public init(value string?, onChange Action[string]? = nil) : base(BlobKind.TextEntry) {
    val = value
    this.onChange = onChange
    Focusable = true
  }
}
