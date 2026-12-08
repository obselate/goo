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
  private var declarationOnChange Callback[string]
  private var declarationOnSubmit Callback[string]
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
  public prop OnChange Callback[string] {
    get -> declarationOnChange
    set {
      CheckMutable()
      declarationOnChange = value
    }
  }

  /// Gets or sets the callback that receives the submitted value.
  public prop OnSubmit Callback[string] {
    get -> declarationOnSubmit
    set {
      CheckMutable()
      declarationOnSubmit = value
    }
  }

  /// Initializes an uncontrolled empty text entry.
  public init() : base(BlobKind.TextEntry) {
    declarationPlaceholder = ""
    Focusable = true
  }

  /// Initializes a text entry with a value and optional change callback.
  public init(value string?, onChange Callback[string] = default(Callback[string])) : base(BlobKind.TextEntry) {
    declarationValue = value
    declarationOnChange = onChange
    declarationPlaceholder = ""
    Focusable = true
  }
}
