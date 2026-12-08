package Goo

import System
import System.Collections.Generic

/// Selects the software keyboard's input purpose.
public enum InputPurpose {
  /// Requests ordinary text.
  Text;
  /// Requests an email address.
  Email;
  /// Requests a URL.
  Url;
  /// Requests an integer.
  Number;
  /// Requests a decimal number.
  Decimal;
  /// Requests a telephone number.
  Phone;
  /// Requests search text.
  Search;
  /// Requests protected text. Use TextEntry for masked display.
  Password;
}

/// Selects the software keyboard's enter action.
public enum EnterAction {
  /// Submits and finishes editing.
  Done;
  /// Submits navigation input.
  Go;
  /// Moves focus to the next field.
  Next;
  /// Submits a search.
  Search;
  /// Submits a message.
  Send;
  /// Requests no submit action.
  None;
}

/// Supplies optional platform editing hints. Desktop hosts ignore these except entry password protection.
public data struct TextInputOptions {
  private var autofillHints []?string

  /// Gets or sets the keyboard purpose. Defaults to Text.
  public prop Purpose InputPurpose { get; init }
  /// Gets or sets the enter action. Defaults to Done.
  public prop EnterAction EnterAction { get; init }
  /// Gets or sets platform autofill hint names, such as username, password or emailAddress.
  public prop AutofillHints IReadOnlyList[string] {
    get -> if let hints = autofillHints { Array.AsReadOnly(hints) } else { Array.Empty[string]() }
    init { autofillHints = copyAutofillHints(value) }
  }

  internal prop AutofillHintValues []string { get -> autofillHints ?? Array.Empty[string]() }

  /// Creates text input options with optional purpose, enter action, and autofill hints.
  public init(
    purpose InputPurpose = InputPurpose.Text,
    enterAction EnterAction = EnterAction.Done,
    autofillHints IReadOnlyList[string]? = nil
  ) {
    Purpose = purpose
    EnterAction = enterAction
    this.autofillHints = copyAutofillHints(autofillHints)
  }
}

private func copyAutofillHints(values IReadOnlyList[string]?) []?string {
  if values == nil || values.Count == 0 { return nil }
  let copy = [values.Count]string
  for i in 0 ... values.Count {
    copy[i] = values[i] ?? ""
  }
  return copy
}
