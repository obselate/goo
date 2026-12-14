package Goo

import System

/// Defines an editable single-line text element.
/// When Value is non-null, the entry is controlled and always reflects Value.
/// When Value is nil, the entry is uncontrolled and manages its own buffer starting from DefaultValue.
public class TextEntry : Element {
  private var declarationReadOnly bool
  private var declarationPlaceholder string
  private var declarationPassword bool
  private var declarationInputOptions TextInputOptions?
  private var declarationOnChange Action[string]?
  private var declarationOnSubmit Action[string]?
  private var declarationValue string?
  private var declarationDefaultValue string?

  internal override func coreBlob() { }

  /// Gets or sets the controlled text value. When nil, the entry is uncontrolled.
  public prop Value string? {
    get -> declarationValue
    set {
      CheckMutable()
      declarationValue = value
    }
  }

  /// Gets or sets the initial text value used when mounting an uncontrolled entry (Value == nil).
  public prop DefaultValue string? {
    get -> declarationDefaultValue
    set {
      CheckMutable()
      declarationDefaultValue = value
    }
  }

  /// Gets or sets whether editing commands are disabled.
  public prop ReadOnly bool {
    get -> declarationReadOnly
    set {
      CheckMutable()
      declarationReadOnly = value
    }
  }

  /// Gets or sets the placeholder shown for an empty value.
  public prop Placeholder string {
    get -> declarationPlaceholder
    set {
      CheckMutable()
      declarationPlaceholder = value ?? ""
    }
  }

  /// Gets or sets whether the value is presented as protected text.
  public prop Password bool {
    get -> declarationPassword
    set {
      CheckMutable()
      declarationPassword = value
    }
  }

  /// Gets or sets optional software keyboard and autofill hints.
  public prop InputOptions TextInputOptions? {
    get -> declarationInputOptions
    set {
      CheckMutable()
      declarationInputOptions = value
    }
  }

  /// Gets or sets the callback that receives each edited value.
  public prop OnChange Action[string]? {
    get -> declarationOnChange
    set {
      CheckMutable()
      declarationOnChange = value
    }
  }

  /// Gets or sets the callback that receives the submitted value.
  public prop OnSubmit Action[string]? {
    get -> declarationOnSubmit
    set {
      CheckMutable()
      declarationOnSubmit = value
    }
  }

  /// Gets or sets the selection highlight color for text elements.
  public prop SelectionColor Color? { get -> styleStorage.GetColor(StyleField.SelectionColor); set {
    styleStorage.SetColor(StyleField.SelectionColor, value)
    onEntriesMutated()
  } }
  /// Gets or sets the placeholder text color.
  public prop PlaceholderColor Color? { get -> styleStorage.GetColor(StyleField.PlaceholderColor); set {
    styleStorage.SetColor(StyleField.PlaceholderColor, value)
    onEntriesMutated()
  } }
  /// Gets or sets the caret color.
  public prop CaretColor Color? { get -> styleStorage.GetColor(StyleField.CaretColor); set {
    styleStorage.SetColor(StyleField.CaretColor, value)
    onEntriesMutated()
  } }

  /// Initializes an uncontrolled empty text entry.
  public init() : base(BlobKind.TextEntry) {
    declarationPlaceholder = ""
    Focusable = true
  }

  /// Initializes a text entry with a value and optional change callback.
  public init(value string?, onChange Action[string]? = nil) : base(BlobKind.TextEntry) {
    declarationValue = value
    declarationOnChange = onChange
    declarationPlaceholder = ""
    Focusable = true
  }
}
