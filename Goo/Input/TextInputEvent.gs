package Goo

import System
import System.Collections.Generic
import System.Collections.ObjectModel

/// Describes transient IME composition Text and its selected UTF-16 SelectionStart and SelectionLength.
public struct TextCompositionEvent : IEquatable[TextCompositionEvent] {
  private var text string?
  /// Gets or initializes the transient composition text.
  public prop Text string { get -> text ?? ""; init -> text = value }
  /// Gets or initializes the UTF-16 selection start.
  public prop SelectionStart int32 { get; init; }
  /// Gets or initializes the UTF-16 selection length.
  public prop SelectionLength int32 { get; init; }

  /// Initializes a text composition event.
  public init(text string, selectionStart int32, selectionLength int32) {
    this.text = text
    SelectionStart = selectionStart
    SelectionLength = selectionLength
  }

  /// Reports whether this composition event equals another.
  public func Equals(other TextCompositionEvent) bool ->
    String.Equals(Text, other.Text, StringComparison.Ordinal)
      && SelectionStart == other.SelectionStart && SelectionLength == other.SelectionLength

  /// Reports whether this composition event equals another object.
  public override func Equals(obj object?) bool -> if obj is TextCompositionEvent other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Text, SelectionStart, SelectionLength)
}

/// Reports whether two text composition events are equal.
public func (left TextCompositionEvent) operator == (right TextCompositionEvent) bool -> left.Equals(right)

/// Reports whether two text composition events differ.
public func (left TextCompositionEvent) operator != (right TextCompositionEvent) bool -> !left.Equals(right)

/// Describes one native IME candidate-list update with Candidates, SelectedCandidate, and Horizontal layout.
public struct TextCandidateEvent : IEquatable[TextCandidateEvent] {
  /// Gets or initializes the IME candidate strings.
  public prop Candidates IReadOnlyList[string] { get; init; }
  /// Gets or initializes the selected candidate index.
  public prop SelectedCandidate int32 { get; init; }
  /// Gets or initializes whether the candidate list is arranged horizontally.
  public prop Horizontal bool { get; init; }

  /// Initializes a text candidate event.
  public init(candidates IReadOnlyList[string], selectedCandidate int32, horizontal bool) {
    Candidates = candidates
    SelectedCandidate = selectedCandidate
    Horizontal = horizontal
  }

  /// Reports whether this candidate event equals another.
  public func Equals(other TextCandidateEvent) bool ->
    Object.Equals(Candidates, other.Candidates)
      && SelectedCandidate == other.SelectedCandidate && Horizontal == other.Horizontal

  /// Reports whether this candidate event equals another object.
  public override func Equals(obj object?) bool -> if obj is TextCandidateEvent other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Candidates, SelectedCandidate, Horizontal)
}

/// Reports whether two text candidate events are equal.
public func (left TextCandidateEvent) operator == (right TextCandidateEvent) bool -> left.Equals(right)

/// Reports whether two text candidate events differ.
public func (left TextCandidateEvent) operator != (right TextCandidateEvent) bool -> !left.Equals(right)

/// Groups optional custom IME callbacks attached to an Element.
public sealed class TextIme {
  /// Gets or initializes the callback that receives committed UTF-16 text while the element has focus.
  public prop OnInput Action[string]? { get; init; }
  /// Gets or initializes the callback that receives transient IME composition updates while the element has focus.
  public prop OnComposition Action[TextCompositionEvent]? { get; init; }
  /// Gets or initializes the callback that receives native IME composition cancellation while the element has focus.
  public prop OnCompositionCancel Action? { get; init; }
  /// Gets or initializes the callback that receives native IME candidate updates while the element has focus.
  public prop OnCandidates Action[TextCandidateEvent]? { get; init; }

  /// Initializes an empty custom IME callback descriptor.
  public init() { }

  /// Initializes a custom IME callback descriptor.
  public init(
    onInput Action[string]?,
    onComposition Action[TextCompositionEvent]? = nil,
    onCompositionCancel Action? = nil,
    onCandidates Action[TextCandidateEvent]? = nil
  ) {
    OnInput = onInput
    OnComposition = onComposition
    OnCompositionCancel = onCompositionCancel
    OnCandidates = onCandidates
  }

  internal func Empty() bool -> OnInput == nil && OnComposition == nil
    && OnCompositionCancel == nil && OnCandidates == nil
}

internal class TextInputCallbackSet {
  internal var OnTextInput Action[string]?
  internal var OnTextComposition Action[TextCompositionEvent]?
  internal var OnTextCompositionCancel Action?
  internal var OnTextCandidates Action[TextCandidateEvent]?

  internal func Empty() bool -> OnTextInput == nil && OnTextComposition == nil
    && OnTextCompositionCancel == nil && OnTextCandidates == nil
}

internal class TextInputCallbacks {
  shared {
    private let emptyCandidates IReadOnlyList[string] =
    ReadOnlyCollection[string](List[string]())

    internal func EmptyCandidates() IReadOnlyList[string] -> emptyCandidates

    internal func Remove(node Node) {
      guard let state = node.InputCallbacksState else { return }
      state.TextInput = nil
      InputCallbacks.PruneNodeCallbacks(node, state)
    }

    internal func BlobIme(blob Blob) TextIme? -> blob.Rare?.Ime

    internal func SetBlobIme(blob Blob, value TextIme?) {
      if let next = value {
        blob.EnsureRare().Ime = next
      } else if let rare = blob.Rare {
        rare.Ime = nil
      }
    }

    internal func Sync(node Node, blob Blob) bool {
      let source = blob.Rare?.Ime
      var destination = node.InputCallbacksState?.TextInput
      let sourcePresence = imePresence(source)
      let destinationPresence = presence(destination)
      if source == nil || source.Empty() {
        if let state = node.InputCallbacksState && state.TextInput != nil {
          state.TextInput = nil
          InputCallbacks.PruneNodeCallbacks(node, state)
        }
        return sourcePresence != destinationPresence
      }
      if destination == nil {
        destination = TextInputCallbackSet()
        InputCallbacks.EnsureNodeCallbacks(node).TextInput = destination
      }
      destination.OnTextInput = source.OnInput
      destination.OnTextComposition = source.OnComposition
      destination.OnTextCompositionCancel = source.OnCompositionCancel
      destination.OnTextCandidates = source.OnCandidates
      return sourcePresence != destinationPresence
    }

    internal func HasBlobCallbacks(blob Blob) bool ->
      if let ime = blob.Rare?.Ime { !ime.Empty() } else { false }

    internal func HasNodeCallbacks(node Node) bool ->
      if let callbacks = node.InputCallbacksState?.TextInput { !callbacks.Empty() } else { false }

    internal func TextInput(node Node) Action[string]? -> nodeCallbacks(node)?.OnTextInput

    internal func TextComposition(node Node) Action[TextCompositionEvent]? ->
      nodeCallbacks(node)?.OnTextComposition

    internal func TextCompositionCancel(node Node) Action? ->
      nodeCallbacks(node)?.OnTextCompositionCancel

    internal func TextCandidates(node Node) Action[TextCandidateEvent]? ->
      nodeCallbacks(node)?.OnTextCandidates

    private func imePresence(ime TextIme?) int32 {
      guard let value = ime else { return 0 }
      var mask = 0
      if value.OnInput != nil { mask = mask | 1 }
      if value.OnComposition != nil { mask = mask | 2 }
      if value.OnCompositionCancel != nil { mask = mask | 4 }
      if value.OnCandidates != nil { mask = mask | 8 }
      return mask
    }

    private func nodeCallbacks(node Node) TextInputCallbackSet? ->
      node.HasSparseInputState ? node.InputCallbacksState?.TextInput : nil

    private func presence(value TextInputCallbackSet?) int32 {
      if value == nil { return 0 }
      var result int32
      if value.OnTextInput != nil { result = result | 1 }
      if value.OnTextComposition != nil { result = result | 2 }
      if value.OnTextCompositionCancel != nil { result = result | 4 }
      if value.OnTextCandidates != nil { result = result | 8 }
      return result
    }
  }
}
