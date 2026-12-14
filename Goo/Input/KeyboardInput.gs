package Goo

import System
import System.Collections.Generic
import System.Diagnostics

internal class KeyboardInput {
  private let focus FocusManager
  private let queue InputEventQueue
  private let releases Dictionary[Key, PendingKeyRelease] = Dictionary[Key, PendingKeyRelease]()
  private var heldTargetMount NodeMount
  private prop heldTarget Node? {
    get -> heldTargetMount.Current
    set -> heldTargetMount = NodeMount(value)
  }
  private var heldFocusGeneration int64
  private var dispatchingKey Key
  private var heldKey Key
  private var heldModifiers KeyModifiers
  private var heldT float64
  private var nextRepeatTicks int64
  private var skipRepeatStep bool
  private var pressedButtonMount NodeMount
  private prop pressedButton Node? {
    get -> pressedButtonMount.Current
    set -> pressedButtonMount = NodeMount(value)
  }
  private var pressedKey Key
  private var pressedFocusGeneration int64
  private var control InputDispatchControl
  private var diagnosticsHook((Key, KeyModifiers) -> bool)?
  private var dispatchGeneration int64
  private var suppressedTextKey Key
  private var compositionActive bool
  private var compositionCommitPending bool
  private var compositionFocusGeneration int64

  internal func RetainsInteraction(root Node) bool {
    if FocusScopes.Contains(root, heldTarget) || FocusScopes.Contains(root, pressedButton) { return true }
    for release in releases.Values {
      if FocusScopes.Contains(root, release.Target.Current)
        || FocusScopes.Contains(root, release.Owner.Current) { return true }
    }
    return false
  }

  internal init(focus FocusManager, queue InputEventQueue) {
    this.focus = focus
    this.queue = queue
    heldKey = Key.Unknown
    pressedKey = Key.Unknown
    dispatchingKey = Key.Unknown
    control = InputDispatchControl()
  }

  internal func SetDiagnosticsHook(value((Key, KeyModifiers) -> bool)?) {
    diagnosticsHook = value
  }

  internal func Bind(host WindowHost) {
    host.KeyPressed += (key Key, modifiers KeyModifiers) -> {
      QueueKeyPress(key, modifiers)
    }
    host.KeyReleased += (key Key, modifiers KeyModifiers) -> {
      QueueKeyRelease(key, modifiers)
    }
  }

  internal func QueueKeyPress(key Key, modifiers KeyModifiers) {
    queue.Add(KeyboardEvent{ Kind: KeyboardEventKind.Press, Key: key, Modifiers: modifiers })
  }

  internal func QueueKeyRelease(key Key, modifiers KeyModifiers) {
    queue.Add(KeyboardEvent{ Kind: KeyboardEventKind.Release, Key: key, Modifiers: modifiers })
  }

  internal func QueueText(text string, focusGeneration int64) {
    queue.Add(KeyboardEvent{ Kind: KeyboardEventKind.Text, Text: text,
      TextFocusGeneration: focusGeneration })
  }

  internal func QueueComposition(text string, selectionStart int32, selectionLength int32,
    focusGeneration int64) {
      queue.Add(KeyboardEvent{
        Kind: KeyboardEventKind.Composition,
        Text: text,
        SelectionStart: selectionStart,
        SelectionLength: selectionLength,
        TextFocusGeneration: focusGeneration,
      })
    }

  internal func QueueCompositionCandidates(candidates IReadOnlyList[string], selected int32,
    horizontal bool, focusGeneration int64) {
      queue.Add(KeyboardEvent{
        Kind: KeyboardEventKind.CompositionCandidates,
        Candidates: candidates,
        SelectedCandidate: selected,
        CandidatesHorizontal: horizontal,
        TextFocusGeneration: focusGeneration,
      })
    }

  internal func QueueCompositionCancel(focusGeneration int64) {
    queue.Add(KeyboardEvent{ Kind: KeyboardEventKind.CompositionCancel,
      TextFocusGeneration: focusGeneration })
  }

  internal func Dispatch(e KeyboardEvent, root Node?, resolver Resolver, text TextInput,
    onKeyPress Action[Key, KeyModifiers]?, repeatStartTicks int64, pointer PointerInput) bool {
    if e.Kind == KeyboardEventKind.Press || e.Kind == KeyboardEventKind.Release {
      heldModifiers = e.Modifiers
    }
    if e.Kind == KeyboardEventKind.Press {
      if e.Key == Key.Tab || e.Key == Key.Left || e.Key == Key.Right || e.Key == Key.Up
        || e.Key == Key.Down || e.Key == Key.Home || e.Key == Key.End
        || e.Key == Key.PageUp || e.Key == Key.PageDown {
          focus.SetKeyboardModality(resolver, true)
        }
      if compositionActive && (compositionFocusGeneration != focus.Generation
        || focus.FocusedNode()?.EditorReadOnly == true) {
        compositionActive = false
      }
      suppressedTextKey = Key.Unknown
      compositionCommitPending = false
      if let hook = diagnosticsHook {
        if hook(e.Key, e.Modifiers) { return true }
      }
      if e.Key == Key.Escape && !compositionActive && Portals.Dismiss(root, PopupDismissReason.Escape) {
        return true
      }
      if resolver.Owner?.PreviewKeyPress(e.Key, e.Modifiers) == true { return true }
      if root == nil || FocusScopes.ModalRoot(root) == nil {
        onKeyPress?.Invoke(e.Key, e.Modifiers)
      }
      pointer.UpdateDragModifiers(root, e.Modifiers)
      let target = focus.FocusedNode() ?? root
      let dispatch = DispatchKeyDown(target, e.Key, e.Modifiers, false, root, resolver, text, pointer)
      if !compositionActive && dispatch.SuppressTextInput { suppressedTextKey = e.Key }
      if dispatch.Repeat && focus.FocusedNode() == target {
        StartKeyRepeat(e.Key, e.Modifiers, repeatStartTicks)
      }
      if !dispatch.Handled && !compositionActive && (root == nil || FocusScopes.ModalRoot(root) == nil) {
        if resolver.Owner?.TryActivateMenuBarShortcut(e.Key, e.Modifiers) == true {
          suppressedTextKey = e.Key
          return true
        }
      }
      return dispatch.Handled
    }
    if e.Kind == KeyboardEventKind.Release {
      try {
        pointer.UpdateDragModifiers(root, e.Modifiers)
        return dispatchKey(focus.FocusedNode() ?? root, e.Key, e.Modifiers, false, false,
          root, resolver, text, pointer).Handled
      } finally {
        if e.Key == suppressedTextKey { suppressedTextKey = Key.Unknown }
        if e.Key == pressedKey { EndPress(root, resolver, pressedButton, false) }
        releases.Remove(e.Key)
        StopKeyRepeat(e.Key)
      }
    }
    if e.TextFocusGeneration != focus.Generation { return false }
    if let value = e.Text {
      if e.Kind == KeyboardEventKind.Text {
        let fromComposition = compositionActive || compositionCommitPending
        compositionActive = false
        compositionCommitPending = false
        if !fromComposition && suppressedTextKey != Key.Unknown { return false }
        return text.HandleChar(root, value)
      }
      if e.Kind == KeyboardEventKind.Composition {
        compositionActive = focus.FocusedNode()?.EditorReadOnly != true
        compositionFocusGeneration = focus.Generation
        compositionCommitPending = false
        suppressedTextKey = Key.Unknown
        return text.HandleComposition(root, value, e.SelectionStart, e.SelectionLength)
      }
    }
    if e.Kind == KeyboardEventKind.CompositionCandidates {
      text.HandleCompositionCandidates(e.Candidates, e.SelectedCandidate, e.CandidatesHorizontal)
    }
    if e.Kind == KeyboardEventKind.CompositionCancel {
      compositionCommitPending = compositionActive
      compositionActive = false
      return text.HandleCompositionCancel(root)
    }
    return false
  }

  internal func Step(dt float64, nowTicks int64, root Node?, resolver Resolver,
    text TextInput, pointer PointerInput) bool {
    if let target = heldTarget {
      if target != focus.FocusedNode() || heldFocusGeneration != focus.Generation || !canReceiveInput(target) {
        resetRepeat()
      }
    } else {
      resetRepeat()
    }
    if heldKey == Key.Unknown {
      return false
    }
    if skipRepeatStep {
      skipRepeatStep = false
      return false
    }
    if nextRepeatTicks != 0 {
      if nowTicks < nextRepeatTicks {
        return false
      }
      nextRepeatTicks = nowTicks + repeatIntervalTicks()
      try {
        return HandleRepeatedKey(root, resolver, text, pointer)
      } catch (error Exception) {
        resetRepeat()
        rethrow
      }
    }
    var changed = false
    heldT = heldT + dt
    if heldT >= 0.4 {
      heldT = 0.4 - 1.0 / 30.0
      try {
        changed = HandleRepeatedKey(root, resolver, text, pointer)
      } catch (error Exception) {
        resetRepeat()
        rethrow
      }
    }
    return changed
  }

  internal func RepeatDeadlineSeconds(elapsed float64 = 0.0) float64 {
    if heldKey == Key.Unknown {
      return Double.PositiveInfinity
    }
    if nextRepeatTicks != 0 {
      let remaining = nextRepeatTicks - Stopwatch.GetTimestamp()
      return remaining <= 0 ? 0.0 : float64(remaining) / float64(Stopwatch.Frequency)
    }
    let remaining = 0.4 - heldT - elapsed
    return remaining <= 0.0 ? 0.0 : remaining
  }

  internal func Reset(resolver Resolver) {
    releases.Clear()
    resetRepeat()
    suppressedTextKey = Key.Unknown
    compositionActive = false
    compositionCommitPending = false
    clearButtonPress(resolver)
  }

  internal func AfterTreeUpdated(resolver Resolver) {
    ClearStalePress(resolver)
    if releases.Count > 0 {
      let stale = List[Key]()
      for item in releases {
        let target = item.Value.Target.Current
        if target == nil || target != focus.FocusedNode() || item.Value.Generation != focus.Generation
          || !canReceiveInput(target) {
          stale.Add(item.Key)
        }
      }
      for key in stale { releases.Remove(key) }
    }
    guard let focused = focus.FocusedNode() else {
      resetRepeat()
      return
    }
    if focused != heldTarget || heldFocusGeneration != focus.Generation || !canReceiveInput(focused) {
      resetRepeat()
    }
  }

  private func StartKeyRepeat(key Key, modifiers KeyModifiers, repeatStartTicks int64) {
    heldTarget = focus.FocusedNode()
    heldFocusGeneration = focus.Generation
    heldKey = key
    heldModifiers = modifiers
    heldT = 0.0
    nextRepeatTicks = repeatStartTicks == 0 ? 0 : repeatStartTicks + firstRepeatDelayTicks()
    skipRepeatStep = repeatStartTicks != 0
  }

  internal func StopKeyRepeat(key Key) {
    if key == heldKey {
      resetRepeat()
    }
  }

  internal func BeginPress(resolver Resolver, n Node) bool {
    if n.Kind != NodeKind.Button || focus.FocusedNode() != n || !canReceiveInput(n) {
      return false
    }
    clearButtonPress(resolver)
    pressedButton = n
    pressedKey = dispatchingKey
    pressedFocusGeneration = focus.Generation
    n.KeyboardPressed = true
    n.Pressed = true
    resolver.Invalidate(n, false)
    return true
  }

  internal func EndPress(root Node?, resolver Resolver, target Node?, activate bool) bool {
    guard let n = pressedButton else { return false }
    if n != target { return false }
    let shouldActivate = activate && focus.FocusedNode() == n
      && pressedFocusGeneration == focus.Generation && canReceiveInput(n)
    clearButtonPress(resolver)
    if shouldActivate { hitActivate(root, n) }
    return true
  }

  private func resetRepeat() {
    heldTarget = nil
    heldKey = Key.Unknown
    heldModifiers = KeyModifiers{}
    heldT = 0.0
    nextRepeatTicks = 0
    skipRepeatStep = false
  }

  private func HandleRepeatedKey(root Node?, resolver Resolver, text TextInput, pointer PointerInput) bool {
    resolver.Owner?.SetInputModifiers(heldModifiers)
    let dispatch = DispatchKeyDown(heldTarget, heldKey, heldModifiers, true, root, resolver, text, pointer)
    if !dispatch.Repeat { resetRepeat() }
    return dispatch.Handled
  }

  private func DispatchKeyDown(target Node?, key Key, modifiers KeyModifiers, repeat bool,
    root Node?, resolver Resolver, text TextInput, pointer PointerInput) KeyboardDispatchResult ->
    dispatchKey(target, key, modifiers, repeat, true, root, resolver, text, pointer)

  private func dispatchKey(target Node?, key Key, modifiers KeyModifiers, repeat bool,
    down bool, root Node?, resolver Resolver, text TextInput, pointer PointerInput) KeyboardDispatchResult{
      var result KeyboardDispatchResult
      guard let start = target else { return result }
      let targetEditsText = WindowInput.TargetEditsText(focus.FocusedNode())
      let startMount = NodeMount(start)
      if !canReceiveInput(start) {
        return result
      }
      dispatchGeneration++
      let generation = dispatchGeneration
      control.Begin(generation)
      let previousKey = dispatchingKey
      dispatchingKey = down ? key : Key.Unknown
      try {
        let focusGeneration = focus.Generation
        // 1. Focused leaf handler runs first so custom controls can intercept before built-in defaults.
        if let leafHandler = down ? InputCallbacks.KeyDown(start) : InputCallbacks.KeyUp(start) {
          let owner = CallbackDispatch.ResolveOwner(leafHandler, CellOwnership.ForCallback(start))
          let previousContext = owner?.BeginCallbackScope()
          var handled = false
          try {
            handled = leafHandler(KeyEvent{ Key: key, Modifiers: modifiers, Repeat: repeat,
              IsComposing: compositionActive, targetEditsText: targetEditsText, Control: control, Generation: generation })
          } finally { owner?.EndCallbackScope(previousContext, handled) }
          if handled {
            result.Handled = true
            result.SuppressTextInput = down
            result.Repeat = down && !compositionActive && focusGeneration == focus.Generation
              && startMount.Current != nil && canReceiveInput(start)
            return result
          }
          if startMount.Current == nil { return result }
        }
        // 2. Focused leaf built-in activation (Button) and editing (TextEntry/TextEditor/Selectable Text).
        if !control.DefaultPrevented && focusGeneration == focus.Generation
          && startMount.Current != nil && canReceiveInput(start) && start == focus.FocusedNode() {
          if start.Kind == NodeKind.Button {
            if down && !compositionActive {
              if (key == Key.Enter || key == Key.KeypadEnter) && modifiers == KeyModifiers.None {
                result.Handled = true
                result.SuppressTextInput = true
                if !repeat { hitActivate(root, start) }
                return result
              }
              if key == Key.Space && modifiers == KeyModifiers.None {
                result.Handled = true
                result.SuppressTextInput = true
                if !repeat { BeginPress(resolver, start) }
                return result
              }
              if key == Key.Escape && pressedButton == start {
                EndPress(root, resolver, start, false)
                result.Handled = true
                result.SuppressTextInput = true
                return result
              }
            } else if !down && key == Key.Space && pressedButton == start && pressedKey == Key.Space {
              EndPress(root, resolver, start, true)
              result.Handled = true
              return result
            }
          } else if start.Kind == NodeKind.Text && start.FocusedTextLink >= 0 && down && !compositionActive
            && (key == Key.Enter || key == Key.KeypadEnter) && modifiers == KeyModifiers.None {
              result.Handled = true
              result.SuppressTextInput = true
              if !repeat { TextLinks.Activate(start, start.FocusedTextLink) }
              return result
          } else if down && !(compositionActive && key != Key.Escape)
            && (start.Kind == NodeKind.Entry || start.Kind == NodeKind.Editor || start.Selectable) {
              result = dispatchTextDefault(start, key, modifiers, repeat, root, resolver, text, pointer)
              if result.Handled { return result }
            }
        }
        // 3. Bubble unhandled keys upward to ancestors up to the FocusScope boundary.
        if !control.PropagationStopped && !start.FocusScopeBoundary {
          var current = start.Parent
          while let node = current {
            let nodeMount = NodeMount(node)
            if let handler = down ? InputCallbacks.KeyDown(node) : InputCallbacks.KeyUp(node) {
              let owner = CallbackDispatch.ResolveOwner(handler, CellOwnership.ForCallback(node))
              let previousContext = owner?.BeginCallbackScope()
              var handled = false
              try {
                handled = handler(KeyEvent{ Key: key, Modifiers: modifiers, Repeat: repeat,
                  IsComposing: compositionActive, targetEditsText: targetEditsText, Control: control, Generation: generation })
              } finally { owner?.EndCallbackScope(previousContext, handled) }
              if handled {
                result.Handled = true
                result.SuppressTextInput = down
                result.Repeat = down && !compositionActive && focusGeneration == focus.Generation
                  && startMount.Current != nil && canReceiveInput(start)
                return result
              }
            }
            if nodeMount.Current == nil { return result }
            if control.PropagationStopped || node.FocusScopeBoundary { break }
            current = node.Parent
          }
        }
        if control.DefaultPrevented {
          result.SuppressTextInput = down
          result.Repeat = down && !compositionActive && focusGeneration == focus.Generation
            && startMount.Current != nil && canReceiveInput(start)
          return result
        }
        if focusGeneration != focus.Generation || startMount.Current == nil || !canReceiveInput(start) {
          return result
        }
        if down && compositionActive && key != Key.Escape { return result }
        if down && key == Key.Tab && !modifiers.HasCtrl && !modifiers.HasAlt && !modifiers.HasSuper {
          result.Handled = true
          result.SuppressTextInput = true
          if !repeat { focus.MoveFocus(root, resolver, !modifiers.HasShift) }
        }
        return result
      } finally {
        control.Finish(generation)
        dispatchingKey = previousKey
      }
    }

  private func dispatchTextDefault(target Node, key Key, modifiers KeyModifiers, repeat bool,
    root Node?, resolver Resolver, text TextInput, pointer PointerInput) KeyboardDispatchResult {
    var result KeyboardDispatchResult
    let plain = !modifiers.HasCtrl && !modifiers.HasAlt && !modifiers.HasSuper
    let primary = InputPolicy.Mac
      ? modifiers.HasSuper && !modifiers.HasCtrl && !modifiers.HasAlt
      : modifiers.HasCtrl && !modifiers.HasSuper && !modifiers.HasAlt
    let word = InputPolicy.Mac
      ? modifiers.HasAlt && !modifiers.HasCtrl && !modifiers.HasSuper : primary
    var kind TextCommandKind?
    if plain {
      kind = switch key {
        case Key.Left: TextCommandKind.MoveLeft
        case Key.Right: TextCommandKind.MoveRight
        case Key.Up: TextCommandKind.MoveUp
        case Key.Down: TextCommandKind.MoveDown
        case Key.PageUp: TextCommandKind.PageUp
        case Key.PageDown: TextCommandKind.PageDown
        case Key.Home: TextCommandKind.MoveLineStart
        case Key.End: TextCommandKind.MoveLineEnd
        case Key.Backspace: TextCommandKind.DeleteBackward
        case Key.Delete: TextCommandKind.DeleteForward
        case _: nil
      }
      if key == Key.Tab {
        result.Handled = true
        result.SuppressTextInput = true
        if !repeat {
          if target.Kind == NodeKind.Editor && !target.EditorReadOnly && target.EditorAcceptsTab {
            text.ExecuteEditorCommand(root, resolver, TextCommand{
              Kind: modifiers.HasShift ? TextCommandKind.Outdent : TextCommandKind.InsertTab })
          } else { focus.MoveFocus(root, resolver, !modifiers.HasShift) }
        }
        return result
      }
      if !target.Selectable && (key == Key.Enter || key == Key.KeypadEnter) {
        kind = target.Kind == NodeKind.Editor && !target.EditorReadOnly
          ? TextCommandKind.Insert : TextCommandKind.Submit
      }
      if !target.Selectable && key == Key.Escape && !modifiers.HasShift {
        result.Handled = true
        result.SuppressTextInput = true
        if !repeat && !pointer.CancelDrag(root) && !text.HandleCompositionCancel(root) {
          text.ExecuteEditorCommand(root, resolver, TextCommand{ Kind: TextCommandKind.CancelEdit })
        }
        compositionActive = false
        compositionCommitPending = false
        return result
      }
    }
    if primary {
      kind = switch key {
        case Key.Home: TextCommandKind.MoveDocumentStart
        case Key.End: TextCommandKind.MoveDocumentEnd
        case Key.A: TextCommandKind.SelectAll
        case Key.C: TextCommandKind.Copy
        case Key.X: TextCommandKind.Cut
        case Key.V: modifiers.HasShift ? TextCommandKind.PastePlainText : TextCommandKind.Paste
        case Key.Z: modifiers.HasShift ? TextCommandKind.Redo : TextCommandKind.Undo
        case _: kind
      }
    }
    if word {
      kind = switch key {
        case Key.Left: TextCommandKind.MoveWordLeft
        case Key.Right: TextCommandKind.MoveWordRight
        case Key.Backspace: TextCommandKind.DeleteWordBackward
        case Key.Delete: TextCommandKind.DeleteWordForward
        case _: kind
      }
    }
    if key == Key.Y && modifiers == KeyModifiers.Ctrl { kind = TextCommandKind.Redo }
    guard let command = kind else { return result }
    result.Handled = !target.Selectable
    result.Repeat = command == TextCommandKind.MoveLeft || command == TextCommandKind.MoveRight
      || command == TextCommandKind.MoveUp || command == TextCommandKind.MoveDown
      || command == TextCommandKind.PageUp || command == TextCommandKind.PageDown
      || command == TextCommandKind.MoveLineStart || command == TextCommandKind.MoveLineEnd
      || command == TextCommandKind.MoveDocumentStart || command == TextCommandKind.MoveDocumentEnd
      || command == TextCommandKind.MoveWordLeft || command == TextCommandKind.MoveWordRight
      || command == TextCommandKind.DeleteBackward || command == TextCommandKind.DeleteForward
      || command == TextCommandKind.DeleteWordBackward || command == TextCommandKind.DeleteWordForward
    if !repeat || result.Repeat {
      let handled = text.ExecuteEditorCommand(root, resolver, command == TextCommandKind.Insert
        ? TextCommand{ Kind: command, Text: "\n" }
        : TextCommand{ Kind: command, ExtendSelection: modifiers.HasShift })
      if target.Selectable { result.Handled = handled }
    }
    result.SuppressTextInput = result.Handled
    return result
  }

  private func firstRepeatDelayTicks() int64 -> int64(Math.Ceiling(0.4 * float64(Stopwatch.Frequency)))

  private func repeatIntervalTicks() int64 -> int64(Math.Ceiling(float64(Stopwatch.Frequency) / 30.0))

  internal func ClearStalePress(resolver Resolver) bool {
    if let n = pressedButtonMount.Captured {
      if focus.FocusedNode() != n || pressedFocusGeneration != focus.Generation || !canReceiveInput(n) {
        clearButtonPress(resolver)
        return true
      }
    }
    return false
  }

  private func clearButtonPress(resolver Resolver) {
    if let n = pressedButtonMount.Captured {
      n.KeyboardPressed = false
      n.Pressed = n.PointerPressCount > 0
      resolver.Invalidate(n, false)
    }
    pressedButton = nil
    pressedKey = Key.Unknown
  }
}

internal enum KeyboardEventKind {
  Press;
  Release;
  Text;
  Composition;
  CompositionCandidates;
  CompositionCancel;
}

internal data struct KeyboardEvent {
  internal var Kind KeyboardEventKind
  internal var Key Key
  internal var Modifiers KeyModifiers
  internal var Text string?
  internal var SelectionStart int32
  internal var SelectionLength int32
  internal var Candidates IReadOnlyList[string]?
  internal var SelectedCandidate int32
  internal var CandidatesHorizontal bool
  internal var TextFocusGeneration int64
}

internal data struct KeyboardDispatchResult {
  internal var Handled bool
  internal var Repeat bool
  internal var SuppressTextInput bool
}

internal data struct PendingKeyRelease {
  internal var Target NodeMount
  internal var Generation int64
  internal var Owner NodeMount
  internal var Action Action
}
