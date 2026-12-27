package Goo

import System
import System.Buffers
import System.Collections.Generic
import System.Collections.ObjectModel

/// Describes the modifier keys for one input event as a compact 1-byte bitmask.
public struct KeyModifiers : IEquatable[KeyModifiers] {
  internal let Bits uint8
  internal init(bits uint8) { Bits = bits }

  /// Reports whether Alt is pressed.
  public prop HasAlt bool { get -> (Bits & uint8(1)) != uint8(0) }
  /// Reports whether Shift is pressed.
  public prop HasShift bool { get -> (Bits & uint8(2)) != uint8(0) }
  /// Reports whether Ctrl is pressed.
  public prop HasCtrl bool { get -> (Bits & uint8(4)) != uint8(0) }
  /// Reports whether Super is pressed.
  public prop HasSuper bool { get -> (Bits & uint8(8)) != uint8(0) }
  /// Reports whether Super on macOS or Ctrl on other systems is held, regardless of other modifiers.
  public prop HasPrimary bool { get -> InputPolicy.Mac ? HasSuper : HasCtrl }

  /// Reports whether all modifier flags in flag are set.
  public func HasFlag(flag KeyModifiers) bool -> (Bits & flag.Bits) == flag.Bits
  /// Inverts modifier flags within the 4 defined modifier bits.
  public func Complement() KeyModifiers -> KeyModifiers(uint8(~Bits & uint8(15)))
  /// Reports whether this modifier set equals another.
  public func Equals(other KeyModifiers) bool -> Bits == other.Bits
  /// Reports whether this modifier set equals another object.
  public override func Equals(obj object?) bool -> obj is KeyModifiers o && Bits == o.Bits
  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> Bits.GetHashCode()

  shared {
    /// Gets a value with no modifier keys pressed.
    public prop None KeyModifiers { get -> KeyModifiers(uint8(0)) }
    /// Gets the Alt modifier flag.
    public prop Alt KeyModifiers { get -> KeyModifiers(uint8(1)) }
    /// Gets the Shift modifier flag.
    public prop Shift KeyModifiers { get -> KeyModifiers(uint8(2)) }
    /// Gets the Ctrl modifier flag.
    public prop Ctrl KeyModifiers { get -> KeyModifiers(uint8(4)) }
    /// Gets the Super (Command/Windows) modifier flag.
    public prop Super KeyModifiers { get -> KeyModifiers(uint8(8)) }
    /// Gets Super on macOS or Ctrl on other systems, evaluated when read.
    public prop Primary KeyModifiers { get -> InputPolicy.Mac ? Super : Ctrl }

    internal func FromFlags(alt bool, shift bool, ctrl bool, superKey bool) KeyModifiers ->
      KeyModifiers(uint8((alt ? 1 : 0) | (shift ? 2 : 0) | (ctrl ? 4 : 0) | (superKey ? 8 : 0)))
  }
}

/// Reports whether two modifier sets are equal.
public func (left KeyModifiers) operator == (right KeyModifiers) bool -> left.Equals(right)
/// Reports whether two modifier sets differ.
public func (left KeyModifiers) operator != (right KeyModifiers) bool -> !left.Equals(right)
/// Inverts modifier flags within the 4 defined modifier bits.
public func (value KeyModifiers) operator ~ () KeyModifiers -> value.Complement()
/// Combines two modifier sets.
public func (left KeyModifiers) operator | (right KeyModifiers) KeyModifiers ->
  KeyModifiers(uint8(left.Bits | right.Bits))
/// Intersects two modifier sets.
public func (left KeyModifiers) operator & (right KeyModifiers) KeyModifiers ->
  KeyModifiers(uint8(left.Bits & right.Bits))

/// Describes a keyboard callback.
public struct KeyEvent {
  /// Gets the physical key.
  public prop Key Key { get; internal init; }
  /// Gets the host platform key code (Android Keycode, desktop SDL scancode, or 0 when unavailable).
  public prop PlatformCode int32 { get; internal init; }
  /// Gets the modifier keys held for this event.
  public prop Modifiers KeyModifiers { get; internal init; }
  /// Reports whether this key down repeats a key that is already held.
  public prop Repeat bool { get; internal init; }
  /// Reports whether platform text composition is active.
  public prop IsComposing bool { get; internal init; }
  /// Reports whether the focused target accepts text editing at dispatch.
  public prop TargetEditsText bool { get -> targetEditsText }
  internal var targetEditsText bool
  internal prop Control InputDispatchControl? { get; init; }
  internal prop Generation int64 { get; init; }

  /// Matches a physical key and exact modifiers, excluding IME composition and repeats.
  public func Is(key Key, modifiers KeyModifiers = default(KeyModifiers), repeat bool = false) bool ->
    !IsComposing && (repeat || !Repeat) && Key == key && Modifiers == modifiers
  /// Stops this event before the next ancestor callback.
  public func StopPropagation() { Control?.Stop(Generation, "KeyEvent.StopPropagation") }
  /// Prevents built-in default handling and direct committed text without stopping ancestor callbacks.
  public func PreventDefault() { Control?.Prevent(Generation, "KeyEvent.PreventDefault") }
}

/// Describes a non-cancelable focus lifecycle callback.
public struct FocusEvent {
  internal prop Control InputDispatchControl? { get; init; }
  internal prop Generation int64 { get; init; }
  /// Stops this lifecycle event before the next ancestor callback. Focus has already changed.
  public func StopPropagation() { Control?.Stop(Generation, "FocusEvent.StopPropagation") }
}

/// Describes transient IME composition Text and its selected UTF-16 SelectionStart and SelectionLength.
public struct TextCompositionEvent : IEquatable[TextCompositionEvent] {
  private var text string?
  /// Gets or initializes the transient composition text.
  public prop Text string { get -> text ?? "" init -> text = value }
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
  public override func Equals(obj object?) bool -> obj is TextCompositionEvent o && Equals(o)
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
  public override func Equals(obj object?) bool -> obj is TextCandidateEvent o && Equals(o)
  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Candidates, SelectedCandidate, Horizontal)
}

/// Reports whether two text candidate events are equal.
public func (left TextCandidateEvent) operator == (right TextCandidateEvent) bool -> left.Equals(right)
/// Reports whether two text candidate events differ.
public func (left TextCandidateEvent) operator != (right TextCandidateEvent) bool -> !left.Equals(right)

/// Groups optional custom IME callbacks attached to an Element.
public class TextIme {
  /// Gets or initializes the callback that receives committed UTF-16 text while the element has focus.
  public prop OnInput Action[string]? { get; init; }
  /// Gets or initializes the callback that receives transient IME composition updates while focused.
  public prop OnComposition Action[TextCompositionEvent]? { get; init; }
  /// Gets or initializes the callback that receives native IME composition cancellation while focused.
  public prop OnCompositionCancel Action? { get; init; }
  /// Gets or initializes the callback that receives native IME candidate updates while the element has focus.
  public prop OnCandidates Action[TextCandidateEvent]? { get; init; }

  /// Initializes an empty custom IME callback descriptor.
  public init() { }

  /// Initializes a custom IME callback descriptor.
  public init(onInput Action[string]?, onComposition Action[TextCompositionEvent]? = nil,
    onCompositionCancel Action? = nil, onCandidates Action[TextCandidateEvent]? = nil) {
    OnInput = onInput
    OnComposition = onComposition
    OnCompositionCancel = onCompositionCancel
    OnCandidates = onCandidates
  }

  internal func Empty() bool ->
    OnInput == nil && OnComposition == nil && OnCompositionCancel == nil && OnCandidates == nil
}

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
  public prop Purpose InputPurpose { get; init; }
  /// Gets or sets the enter action. Nil uses no action for multiline text, Search for a search purpose, and Done otherwise.
  public prop EnterAction EnterAction? { get; init; }
  /// Gets or sets platform autofill hint names, such as username, password or emailAddress.
  public prop AutofillHints IReadOnlyList[string] {
    get -> if let hints = autofillHints { Array.AsReadOnly(hints) } else { Array.Empty[string]() }
    init { autofillHints = copyAutofillHints(value) }
  }
  internal prop AutofillHintValues []string { get -> autofillHints ?? Array.Empty[string]() }

  /// Creates text input options with optional purpose, enter action, and autofill hints.
  public init(purpose InputPurpose = InputPurpose.Text, enterAction EnterAction? = nil,
    autofillHints IReadOnlyList[string]? = nil) {
    Purpose = purpose
    EnterAction = enterAction
    this.autofillHints = copyAutofillHints(autofillHints)
  }

  /// Reports whether these input options equal another.
  public func Equals(other TextInputOptions) bool {
    if Purpose != other.Purpose || EnterAction != other.EnterAction { return false }
    let (l, r) = (AutofillHintValues, other.AutofillHintValues)
    if l.Length != r.Length { return false }
    for i in 0 ... l.Length { if !String.Equals(l[i], r[i], StringComparison.Ordinal) { return false } }
    return true
  }

  /// Reports whether these input options equal another object.
  public override func Equals(obj object?) bool -> obj is TextInputOptions o && Equals(o)

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 {
    let hash = HashCode()
    hash.Add(int32(Purpose))
    hash.Add(EnterAction)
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
  for i in 0 ... values.Count { copy[i] = values[i] ?? "" }
  return copy
}

internal class InputCallbackSet {
  internal var FocusTarget ElementHandle?
  internal var FocusNavigation FocusNavigation?
  internal var OnKeyDown Func[KeyEvent, bool]?
  internal var OnKeyUp Func[KeyEvent, bool]?
  internal var OnFocus Action[FocusEvent]?
  internal var OnBlur Action[FocusEvent]?
  internal var OnPointerEnter Action[PointerEvent]?
  internal var OnPointerLeave Action[PointerEvent]?
  internal var TextInput TextInputCallbackSet?
  internal var DragDrop DragDropBinding?
  internal var Gestures GestureBinding?

  internal func Empty() bool -> OnKeyDown == nil && OnKeyUp == nil && OnFocus == nil && OnBlur == nil
    && OnPointerEnter == nil && OnPointerLeave == nil && FocusTarget == nil && FocusNavigation == nil
    && TextInput == nil && DragDrop == nil && Gestures == nil
}

internal class TextInputCallbackSet {
  internal var OnTextInput Action[string]?
  internal var OnTextComposition Action[TextCompositionEvent]?
  internal var OnTextCompositionCancel Action?
  internal var OnTextCandidates Action[TextCandidateEvent]?
  internal func Empty() bool -> OnTextInput == nil && OnTextComposition == nil
    && OnTextCompositionCancel == nil && OnTextCandidates == nil
}

internal shared class InputCallbacks {
  internal func Remove(n Node) -> n.InputCallbacksState = nil
  internal func EnsureNodeCallbacks(n Node) InputCallbackSet -> n.InputCallbacksState ??= InputCallbackSet()
  internal func PruneNodeCallbacks(n Node, set InputCallbackSet) {
    if set.Empty() { n.InputCallbacksState = nil }
  }

  internal func BlobFocusTarget(b Blob) ElementHandle? -> (b as Element?)?.inputCallbacks?.FocusTarget
  internal func BlobFocusNavigation(b Blob) FocusNavigation? -> (b as Element?)?.inputCallbacks?.FocusNavigation
  internal func BlobKeyDown(b Blob) Func[KeyEvent, bool]? -> (b as Element?)?.inputCallbacks?.OnKeyDown
  internal func BlobKeyUp(b Blob) Func[KeyEvent, bool]? -> (b as Element?)?.inputCallbacks?.OnKeyUp
  internal func BlobFocus(b Blob) Action[FocusEvent]? -> (b as Element?)?.inputCallbacks?.OnFocus
  internal func BlobBlur(b Blob) Action[FocusEvent]? -> (b as Element?)?.inputCallbacks?.OnBlur
  internal func BlobPointerEnter(b Blob) Action[PointerEvent]? -> (b as Element?)?.inputCallbacks?.OnPointerEnter
  internal func BlobPointerLeave(b Blob) Action[PointerEvent]? -> (b as Element?)?.inputCallbacks?.OnPointerLeave

  internal func FocusTarget(n Node) ElementHandle? -> n.InputCallbacksState?.FocusTarget
  internal func FocusNavigation(n Node) FocusNavigation? -> n.InputCallbacksState?.FocusNavigation
  internal func KeyDown(n Node) Func[KeyEvent, bool]? -> n.InputCallbacksState?.OnKeyDown
  internal func KeyUp(n Node) Func[KeyEvent, bool]? -> n.InputCallbacksState?.OnKeyUp
  internal func Focus(n Node) Action[FocusEvent]? -> n.InputCallbacksState?.OnFocus
  internal func Blur(n Node) Action[FocusEvent]? -> n.InputCallbacksState?.OnBlur
  internal func PointerEnter(n Node) Action[PointerEvent]? -> n.InputCallbacksState?.OnPointerEnter
  internal func PointerLeave(n Node) Action[PointerEvent]? -> n.InputCallbacksState?.OnPointerLeave
  internal func HasBlobCallbacks(b Blob) bool -> (b as Element?)?.inputCallbacks?.Empty() == false
  internal func HasNodeCallbacks(n Node) bool -> n.InputCallbacksState?.Empty() == false

  private func editBlob(b Blob, has bool, apply Action[InputCallbackSet]) bool {
    guard let el = b as Element? else { return false }
    if el.inputCallbacks == nil && !has { return false }
    let cb = el.inputCallbacks ??= InputCallbackSet()
    apply(cb)
    if !cb.Empty() { return true }
    el.inputCallbacks = nil
    return false
  }

  internal func SetBlobFocusTarget(b Blob, v ElementHandle?) {
    let _ = editBlob(b, v != nil, cb -> { cb.FocusTarget = v })
  }
  internal func SetBlobFocusNavigation(b Blob, v FocusNavigation?) {
    let normalized = v != nil && !v.IsEmpty ? v : nil
    let _ = editBlob(b, normalized != nil, cb -> { cb.FocusNavigation = normalized })
  }
  internal func SetFocusTarget(n Node, target ElementHandle?) bool {
    if FocusTarget(n) == target { return false }
    let cb = EnsureNodeCallbacks(n)
    cb.FocusTarget = target
    PruneNodeCallbacks(n, cb)
    InputMetadata.Refresh(n)
    return true
  }
  internal func SetBlobKeyDown(b Blob, v Func[KeyEvent, bool]?) bool ->
    editBlob(b, v != nil, c -> { c.OnKeyDown = v })
  internal func SetBlobKeyUp(b Blob, v Func[KeyEvent, bool]?) bool ->
    editBlob(b, v != nil, c -> { c.OnKeyUp = v })
  internal func SetBlobFocus(b Blob, v Action[FocusEvent]?) bool -> editBlob(b, v != nil, c -> { c.OnFocus = v })
  internal func SetBlobBlur(b Blob, v Action[FocusEvent]?) bool -> editBlob(b, v != nil, c -> { c.OnBlur = v })
  internal func SetBlobPointerEnter(b Blob, v Action[PointerEvent]?) bool ->
    editBlob(b, v != nil, c -> { c.OnPointerEnter = v })
  internal func SetBlobPointerLeave(b Blob, v Action[PointerEvent]?) bool ->
    editBlob(b, v != nil, c -> { c.OnPointerLeave = v })

  internal func Sync(n Node, b Blob) bool {
    let src = (b as Element?)?.inputCallbacks
    var dst = n.InputCallbacksState
    if src == nil && dst == nil { return false }
    let changed = presence(src) != presence(dst) || src?.FocusTarget != dst?.FocusTarget
    dst ??= EnsureNodeCallbacks(n)
    dst.OnKeyDown = src?.OnKeyDown
    dst.FocusTarget = src?.FocusTarget
    dst.FocusNavigation = src?.FocusNavigation
    dst.OnKeyUp = src?.OnKeyUp
    dst.OnFocus = src?.OnFocus
    dst.OnBlur = src?.OnBlur
    dst.OnPointerEnter = src?.OnPointerEnter
    dst.OnPointerLeave = src?.OnPointerLeave
    if src == nil { PruneNodeCallbacks(n, dst) }
    return changed
  }

  private func presence(v InputCallbackSet?) int32 ->
    v == nil ? 0 : (v.OnKeyDown != nil ? 1 : 0) | (v.OnKeyUp != nil ? 2 : 0) | (v.OnFocus != nil ? 4 : 0)
      | (v.OnBlur != nil ? 8 : 0) | (v.OnPointerEnter != nil ? 16 : 0) | (v.OnPointerLeave != nil ? 32 : 0)
}

internal shared class TextInputCallbacks {
  private let emptyCandidates IReadOnlyList[string] = ReadOnlyCollection[string](List[string]())
  internal func EmptyCandidates() IReadOnlyList[string] -> emptyCandidates

  internal func Remove(n Node) {
    guard let st = n.InputCallbacksState else { return }
    st.TextInput = nil
    InputCallbacks.PruneNodeCallbacks(n, st)
  }

  internal func BlobIme(b Blob) TextIme? -> b.Rare?.Ime
  internal func SetBlobIme(b Blob, v TextIme?) {
    if v?.OnInput != nil && (b.Kind == BlobKind.TextEntry || b.Kind == BlobKind.TextEditor) {
      throw InvalidOperationException("A ${b.GetType().Name} takes the text itself. Use OnChange instead of TextIme.OnInput.")
    }
    if let next = v { b.EnsureRare().Ime = next } else if let rare = b.Rare { rare.Ime = nil }
  }

  private func mask4(a object?, b object?, c object?, d object?) int32 ->
    (a != nil ? 1 : 0) | (b != nil ? 2 : 0) | (c != nil ? 4 : 0) | (d != nil ? 8 : 0)

  internal func Sync(n Node, b Blob) bool {
    let (src, dst) = (b.Rare?.Ime, n.InputCallbacksState?.TextInput)
    let sm = src == nil ? 0 : mask4(src.OnInput, src.OnComposition, src.OnCompositionCancel, src.OnCandidates)
    let dm = dst == nil ? 0
      : mask4(dst.OnTextInput, dst.OnTextComposition, dst.OnTextCompositionCancel, dst.OnTextCandidates)
    if src == nil || src.Empty() {
      if dst != nil { Remove(n) }
      return sm != dm
    }
    let t = dst ?? (InputCallbacks.EnsureNodeCallbacks(n).TextInput ??= TextInputCallbackSet())
    t.OnTextInput = src.OnInput
    t.OnTextComposition = src.OnComposition
    t.OnTextCompositionCancel = src.OnCompositionCancel
    t.OnTextCandidates = src.OnCandidates
    return sm != dm
  }

  internal func HasBlobCallbacks(b Blob) bool -> b.Rare?.Ime?.Empty() == false
  internal func HasNodeCallbacks(n Node) bool -> n.InputCallbacksState?.TextInput?.Empty() == false
  internal func TextInput(n Node) Action[string]? -> nodeCallbacks(n)?.OnTextInput
  internal func TextComposition(n Node) Action[TextCompositionEvent]? -> nodeCallbacks(n)?.OnTextComposition
  internal func TextCompositionCancel(n Node) Action? -> nodeCallbacks(n)?.OnTextCompositionCancel
  internal func TextCandidates(n Node) Action[TextCandidateEvent]? -> nodeCallbacks(n)?.OnTextCandidates
  private func nodeCallbacks(n Node) TextInputCallbackSet? ->
    n.HasSparseInputState ? n.InputCallbacksState?.TextInput : nil
}

internal shared class TextLinks {
  private func copyRects(n Node, span TextRange, rented []ElementRect, out req int32) ([]ElementRect)? {
    if !TextGeometryQueries.CopyRangeRects(n, span, TextCoordinateSpace.Element, rented.AsSpan(), out req) {
      return nil
    }
    if req <= rented.Length { return rented }
    let rects = [req]ElementRect
    TextGeometryQueries.CopyRangeRects(n, span, TextCoordinateSpace.Element, rects.AsSpan(), out req)
    return rects
  }

  internal func HitTest(n Node, wx float32, wy float32) int32 {
    guard let links = n.TextLinks && links.Length != 0 && !n.Retired && !n.Disabled
      && inputSubLocalPt(n, wx, wy, out var p) else { return -1 }
    TextGeometryQueries.Prepare(n)
    let rented = ArrayPool[ElementRect].Shared.Rent(32)
    try {
      for i in 0 ... links.Length {
        if let rects = copyRects(n, links[i].Range, rented, out var count) {
          for r in 0 ... count {
            let b = rects[r]
            if p.X >= b.X && p.X <= b.X + b.Width && p.Y >= b.Y && p.Y <= b.Y + b.Height { return i }
          }
        }
      }
      return -1
    } finally { ArrayPool[ElementRect].Shared.Return(rented) }
  }

  internal func Activate(n Node, index int32) bool {
    guard let links = n.TextLinks && index >= 0 && index < links.Length && !n.Retired && !n.Disabled else {
      return false
    }
    let link = links[index]
    if link.OnClick == nil && link.OnClickAsync == nil { return false }
    let owner = CellOwnership.ForCallback(n)
    if let h = link.OnClick { CallbackDispatch.Invoke(h, owner) }
    if let ah = link.OnClickAsync { CallbackDispatch.InvokeAsync(ah, owner) }
    return true
  }

  internal func Bounds(n Node, r TextRange, ox float64, oy float64) ElementRect {
    TextGeometryQueries.Prepare(n)
    let rented = ArrayPool[ElementRect].Shared.Rent(32)
    try {
      guard let rects = copyRects(n, r, rented, out var count) && count > 0 else {
        return ElementRect{ X: float64(n.Rect.X) - ox, Y: float64(n.Rect.Y) - oy }
      }
      var (minX, minY, maxX, maxY) = (Double.PositiveInfinity, Double.PositiveInfinity,
        Double.NegativeInfinity, Double.NegativeInfinity)
      for i in 0 ... count {
        let r = rects[i]
        minX = Math.Min(minX, r.X)
        minY = Math.Min(minY, r.Y)
        maxX = Math.Max(maxX, r.X + r.Width)
        maxY = Math.Max(maxY, r.Y + r.Height)
      }
      return !Double.IsFinite(minX) ? ElementRect{} : ElementRect{ X: float64(n.Rect.X) + minX - ox,
        Y: float64(n.Rect.Y) + minY - oy, Width: Math.Max(0.0, maxX - minX), Height: Math.Max(0.0, maxY - minY) }
    } finally { ArrayPool[ElementRect].Shared.Return(rented) }
  }
}

internal data struct EditState {
  internal var Text string
  internal var Caret int32
  internal var Anchor int32
}

internal shared class Edit {
  internal func Selected(s EditState) string -> TextInput.SliceClamped(s.Text, s.Caret, s.Anchor)

  internal func Insert(s EditState, str string) EditState {
    let (lo, hi) = (Math.Min(s.Caret, s.Anchor), Math.Max(s.Caret, s.Anchor))
    let c = lo + str.Length
    return EditState{ Text: s.Text.Substring(0, lo) + str + s.Text.Substring(hi), Caret: c, Anchor: c }
  }

  internal func Backspace(s EditState) EditState -> deleteStep(s, false)
  internal func Delete(s EditState) EditState -> deleteStep(s, true)

  private func deleteStep(s EditState, fwd bool) EditState {
    if s.Caret != s.Anchor { return Insert(s, "") }
    let starts = UnicodeGraphemes.Starts(s.Text)
    let cur = stepElement(starts, s.Text.Length, s.Caret, 0)
    if fwd ? cur == s.Text.Length : cur == 0 { return s }
    let (a, b) = fwd ? (cur, stepElement(starts, s.Text.Length, cur, 1))
      : (stepElement(starts, s.Text.Length, cur, -1), cur)
    return EditState{ Text: s.Text.Substring(0, a) + s.Text.Substring(b), Caret: a, Anchor: a }
  }

  internal func Home(s EditState, extend bool) EditState -> place(s, 0, extend)
  internal func End(s EditState, extend bool) EditState -> place(s, s.Text.Length, extend)
  internal func WordLeft(s EditState, extend bool) EditState -> place(s, prevWord(s.Text, s.Caret), extend)
  internal func WordRight(s EditState, extend bool) EditState -> place(s, nextWord(s.Text, s.Caret), extend)
  internal func KillWordLeft(s EditState) EditState -> killWord(s, false)
  internal func KillWordRight(s EditState) EditState -> killWord(s, true)
  internal func SelectAll(s EditState) EditState -> EditState{ Text: s.Text, Caret: s.Text.Length, Anchor: 0 }

  internal func SelectWordAt(s EditState, index int32) EditState {
    let r = TextSelectionRanges.Word(s.Text, index)
    return EditState{ Text: s.Text, Anchor: r.Start, Caret: r.Start + r.Length }
  }

  private func killWord(s EditState, right bool) EditState -> s.Caret != s.Anchor ? Insert(s, "")
    : Insert(EditState{ Text: s.Text, Caret: s.Caret,
      Anchor: right ? nextWord(s.Text, s.Caret) : prevWord(s.Text, s.Caret) }, "")

  private func place(s EditState, index int32, extend bool) EditState {
    let c = Math.Clamp(index, 0, s.Text.Length)
    return EditState{ Text: s.Text, Caret: c, Anchor: extend ? s.Anchor : c }
  }

  private func prevWord(text string, from int32) int32 {
    let starts = UnicodeGraphemes.Starts(text)
    var (i, latest, prev, limit) = (0, 0, false, stepElement(starts, text.Length, from, 0))
    while i < limit {
      let cur = TextSelectionRanges.IsWord(text, i)
      if cur && !prev { latest = i }
      prev = cur
      i = stepElement(starts, text.Length, i, 1)
    }
    return latest
  }

  private func nextWord(text string, from int32) int32 {
    let starts = UnicodeGraphemes.Starts(text)
    var i = stepElement(starts, text.Length, from, 0)
    while i < text.Length && !TextSelectionRanges.IsWord(text, i) { i = stepElement(starts, text.Length, i, 1) }
    while i < text.Length && TextSelectionRanges.IsWord(text, i) { i = stepElement(starts, text.Length, i, 1) }
    return i
  }

  internal func StepGrapheme(text string, from int32, dir int32) int32 ->
    stepElement(UnicodeGraphemes.Starts(text), text.Length, from, dir)

  private func stepElement(starts []int32, length int32, from int32, dir int32) int32 {
    if dir < 0 {
      let t = Math.Min(from, length)
      if t <= 0 { return 0 }
      let pos = Array.BinarySearch[int32](starts, t)
      let prior = (pos >= 0 ? pos : ~pos) - 1
      return prior < 0 ? 0 : starts[prior]
    }
    let t = Math.Max(0, from)
    if t >= length { return length }
    let pos = Array.BinarySearch[int32](starts, t)
    if dir == 0 { return pos >= 0 ? starts[pos] : starts[~pos - 1] }
    let next = pos >= 0 ? pos + 1 : ~pos
    return next < starts.Length ? starts[next] : length
  }
}
