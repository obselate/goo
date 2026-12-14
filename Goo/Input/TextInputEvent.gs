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

internal class TextInputCallbackSet {
  internal var OnTextInput Callback[string]
  internal var OnTextComposition Callback[TextCompositionEvent]
  internal var OnTextCompositionCancel Callback
  internal var OnTextCandidates Callback[TextCandidateEvent]

  internal func Empty() bool -> OnTextInput.IsEmpty && OnTextComposition.IsEmpty
    && OnTextCompositionCancel.IsEmpty && OnTextCandidates.IsEmpty
}

// Text callbacks are separate from keyboard callbacks so key-only participants stay small.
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

    internal func SetBlobTextInput(blob Blob, value Callback[string]) bool {
      let callbacks = blobCallbacks(blob, !value.IsEmpty)
      if callbacks == nil { return false }
      callbacks.OnTextInput = value
      return finishBlob(blob, callbacks)
    }

    internal func BlobTextInput(blob Blob) Callback[string] -> blob.Rare?.TextInputCallbacks?.OnTextInput ?? Callback[string].Empty

    internal func SetBlobTextComposition(blob Blob, value Callback[TextCompositionEvent]) bool {
      let callbacks = blobCallbacks(blob, !value.IsEmpty)
      if callbacks == nil { return false }
      callbacks.OnTextComposition = value
      return finishBlob(blob, callbacks)
    }

    internal func BlobTextComposition(blob Blob) Callback[TextCompositionEvent] ->
      blob.Rare?.TextInputCallbacks?.OnTextComposition ?? Callback[TextCompositionEvent].Empty

    internal func SetBlobTextCompositionCancel(blob Blob, value Callback) bool {
      let callbacks = blobCallbacks(blob, !value.IsEmpty)
      if callbacks == nil { return false }
      callbacks.OnTextCompositionCancel = value
      return finishBlob(blob, callbacks)
    }

    internal func BlobTextCompositionCancel(blob Blob) Callback ->
      blob.Rare?.TextInputCallbacks?.OnTextCompositionCancel ?? Callback.Empty

    internal func SetBlobTextCandidates(blob Blob, value Callback[TextCandidateEvent]) bool {
      let callbacks = blobCallbacks(blob, !value.IsEmpty)
      if callbacks == nil { return false }
      callbacks.OnTextCandidates = value
      return finishBlob(blob, callbacks)
    }

    internal func BlobTextCandidates(blob Blob) Callback[TextCandidateEvent] ->
      blob.Rare?.TextInputCallbacks?.OnTextCandidates ?? Callback[TextCandidateEvent].Empty

    internal func Sync(node Node, blob Blob) bool {
      let source = blob.Rare?.TextInputCallbacks
      var destination = node.InputCallbacksState?.TextInput
      let sourcePresence = presence(source)
      let destinationPresence = presence(destination)
      if source == nil {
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
      destination.OnTextInput = source.OnTextInput
      destination.OnTextComposition = source.OnTextComposition
      destination.OnTextCompositionCancel = source.OnTextCompositionCancel
      destination.OnTextCandidates = source.OnTextCandidates
      return sourcePresence != destinationPresence
    }

    internal func HasBlobCallbacks(blob Blob) bool ->
      if let callbacks = blob.Rare?.TextInputCallbacks { !callbacks.Empty() } else { false }

    internal func HasNodeCallbacks(node Node) bool ->
      if let callbacks = node.InputCallbacksState?.TextInput { !callbacks.Empty() } else { false }

    internal func TextInput(node Node) Callback[string] -> nodeCallbacks(node)?.OnTextInput ?? Callback[string].Empty

    internal func TextComposition(node Node) Callback[TextCompositionEvent] ->
      nodeCallbacks(node)?.OnTextComposition ?? Callback[TextCompositionEvent].Empty

    internal func TextCompositionCancel(node Node) Callback ->
      nodeCallbacks(node)?.OnTextCompositionCancel ?? Callback.Empty

    internal func TextCandidates(node Node) Callback[TextCandidateEvent] ->
      nodeCallbacks(node)?.OnTextCandidates ?? Callback[TextCandidateEvent].Empty

    private func blobCallbacks(blob Blob, create bool) TextInputCallbackSet? {
      if let existing = blob.Rare?.TextInputCallbacks { return existing }
      if !create { return nil }
      let created = TextInputCallbackSet()
      blob.EnsureRare().TextInputCallbacks = created
      return created
    }

    private func finishBlob(blob Blob, callbacks TextInputCallbackSet) bool {
      if callbacks.Empty() {
        if let rare = blob.Rare { rare.TextInputCallbacks = nil }
        return false
      }
      return true
    }

    private func nodeCallbacks(node Node) TextInputCallbackSet? ->
      node.HasSparseInputState ? node.InputCallbacksState?.TextInput : nil

    private func presence(value TextInputCallbackSet?) int32 {
      if value == nil { return 0 }
      var result int32
      if !value.OnTextInput.IsEmpty { result = result | 1 }
      if !value.OnTextComposition.IsEmpty { result = result | 2 }
      if !value.OnTextCompositionCancel.IsEmpty { result = result | 4 }
      if !value.OnTextCandidates.IsEmpty { result = result | 8 }
      return result
    }
  }
}
