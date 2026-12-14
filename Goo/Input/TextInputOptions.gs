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
public struct TextInputOptions : IEquatable[TextInputOptions] {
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

  /// Reports whether these input options equal another.
  public func Equals(other TextInputOptions) bool {
    if Purpose != other.Purpose || EnterAction != other.EnterAction { return false }
    let left = AutofillHintValues
    let right = other.AutofillHintValues
    if left.Length != right.Length { return false }
    for i in 0 ... left.Length {
      if !String.Equals(left[i], right[i], StringComparison.Ordinal) { return false }
    }
    return true
  }

  /// Reports whether these input options equal another object.
  public override func Equals(obj object?) bool -> if obj is TextInputOptions other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 {
    let hash = HashCode()
    hash.Add(int32(Purpose))
    hash.Add(int32(EnterAction))
    for hint in AutofillHintValues { hash.Add(hint, StringComparer.Ordinal) }
    return hash.ToHashCode()
  }
}

/// Reports whether two text input option sets are equal.
public func (left TextInputOptions) operator == (right TextInputOptions) bool -> left.Equals(right)

/// Reports whether two text input option sets differ.
public func (left TextInputOptions) operator != (right TextInputOptions) bool -> !left.Equals(right)

private func copyAutofillHints(values IReadOnlyList[string]?) []?string {
  if values == nil || values.Count == 0 { return nil }
  let copy = [values.Count]string
  for i in 0 ... values.Count {
    copy[i] = values[i] ?? ""
  }
  return copy
}
