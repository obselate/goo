package Goo

import System
import System.Collections.Generic
import System.Diagnostics

internal class KeyboardInput(focus FocusManager, queue InputEventQueue) {
  private var heldTargetM NodeMount
  private var heldFocusGen int64
  private var dispatchingKey Key = Key.Unknown
  private var heldKey Key = Key.Unknown
  private var heldPlatformCode int32
  private var heldMods KeyModifiers
  private var heldT float64
  private var nextRepeatTicks int64
  private var skipRepeatStep bool
  private var pressedBtnM NodeMount
  private var pressedKey Key = Key.Unknown
  private var pressedFocusGen int64
  private let control InputDispatchControl = InputDispatchControl()
  private var diagHook((Key, KeyModifiers) -> bool)?
  private var dispatchGen int64
  private var suppressedTextKey Key
  private var compActive bool
  private var compCommitPending bool
  private var compFocusGen int64

  internal func RetainsInteraction(root Node) bool ->
    FocusScopes.Contains(root, heldTargetM.Current) || FocusScopes.Contains(root, pressedBtnM.Current)
  internal func SetDiagnosticsHook(value((Key, KeyModifiers) -> bool)?) -> diagHook = value

  internal func Bind(host WindowHost) {
    host.KeyPressed += (k, m, c) -> QueueKeyPress(k, m, c)
    host.KeyReleased += (k, m, c) -> QueueKeyRelease(k, m, c)
  }

  internal func QueueKeyPress(k Key, m KeyModifiers, platformCode int32 = 0,
    repeat bool = false, suppressAutoRepeat bool = false) ->
    queue.Add(KeyboardEvent{
      Kind: KeyboardEventKind.Press, Key: k, Modifiers: m, PlatformCode: platformCode,
      Repeat: repeat, SuppressAutoRepeat: suppressAutoRepeat })
  internal func QueueKeyRelease(k Key, m KeyModifiers, platformCode int32 = 0) ->
    queue.Add(KeyboardEvent{ Kind: KeyboardEventKind.Release, Key: k, Modifiers: m, PlatformCode: platformCode })
  internal func QueueText(text string, gen int64) ->
    queue.Add(KeyboardEvent{ Kind: KeyboardEventKind.Text, Text: text, TextFocusGeneration: gen })
  internal func QueueComposition(text string, s int32, l int32, gen int64) ->
    queue.Add(KeyboardEvent{ Kind: KeyboardEventKind.Composition, Text: text, SelectionStart: s,
      SelectionLength: l, TextFocusGeneration: gen })
  internal func QueueCompositionCandidates(cands IReadOnlyList[string], sel int32, horiz bool, gen int64) ->
    queue.Add(KeyboardEvent{ Kind: KeyboardEventKind.CompositionCandidates, Candidates: cands,
      SelectedCandidate: sel, CandidatesHorizontal: horiz, TextFocusGeneration: gen })
  internal func QueueCompositionCancel(gen int64) ->
    queue.Add(KeyboardEvent{ Kind: KeyboardEventKind.CompositionCancel, TextFocusGeneration: gen })

  internal func Dispatch(e KeyboardEvent, root Node?, resolver Resolver, text TextInput,
    onKeyPress Action[Key, KeyModifiers]?, repeatStartTicks int64, pointer PointerInput) bool {
    switch e.Kind {
      case KeyboardEventKind.Press {
        heldMods = e.Modifiers
        if e.Key == Key.Tab || (e.Key >= Key.Right && e.Key <= Key.End)
          || (e.Key >= Key.Select && e.Key <= Key.GamepadThumbRight) {
          focus.SetKeyboardModality(resolver, true)
        }
        if compActive && (compFocusGen != focus.Generation || focus.FocusedNode()?.EditorReadOnly == true) {
          compActive = false
        }
        suppressedTextKey = Key.Unknown
        compCommitPending = false
        if diagHook?.Invoke(e.Key, e.Modifiers) == true { return true }
        if e.Key == Key.Escape && !compActive && Portals.Dismiss(root, PopupDismissReason.Escape) { return true }
        if resolver.Owner?.PreviewKeyPress(e.Key, e.Modifiers) == true { return true }
        let modalFree = root == nil || FocusScopes.ModalRoot(root) == nil
        if modalFree { onKeyPress?.Invoke(e.Key, e.Modifiers) }
        pointer.UpdateDragModifiers(root, e.Modifiers)
        let target = focus.FocusedNode() ?? root
        let d = dispatchKey(target, e.Key, e.Modifiers, e.PlatformCode, e.Repeat, true, root, resolver, text, pointer)
        if !compActive && d.SuppressTextInput { suppressedTextKey = e.Key }
        if !e.SuppressAutoRepeat && !e.Repeat && d.Repeat && focus.FocusedNode() == target {
          heldTargetM = NodeMount(focus.FocusedNode())
          heldFocusGen = focus.Generation
          heldKey = e.Key
          heldPlatformCode = e.PlatformCode
          heldMods = e.Modifiers
          heldT = 0.0
          nextRepeatTicks = repeatStartTicks == 0 ? 0
            : repeatStartTicks + int64(Math.Ceiling(0.4 * float64(Stopwatch.Frequency)))
          skipRepeatStep = repeatStartTicks != 0
        }
        if !d.Handled && !compActive && modalFree
          && resolver.Owner?.TryActivateMenuBarShortcut(e.Key, e.Modifiers) == true {
          suppressedTextKey = e.Key
          return true
        }
        return d.Handled
      }
      case KeyboardEventKind.Release {
        heldMods = e.Modifiers
        try {
          pointer.UpdateDragModifiers(root, e.Modifiers)
          return dispatchKey(focus.FocusedNode() ?? root, e.Key, e.Modifiers, e.PlatformCode, false, false,
            root, resolver, text, pointer).Handled
        } finally {
          if e.Key == suppressedTextKey { suppressedTextKey = Key.Unknown }
          if e.Key == pressedKey { EndPress(root, resolver, pressedBtnM.Current, false) }
          StopKeyRepeat(e.Key)
        }
      }
      case KeyboardEventKind.Text {
        if e.TextFocusGeneration != focus.Generation { return false }
        let fromComp = compActive || compCommitPending
        compActive = false
        compCommitPending = false
        return e.Text != nil && (fromComp || suppressedTextKey == Key.Unknown) && text.HandleChar(root, e.Text!!)
      }
      case KeyboardEventKind.Composition {
        guard let v = e.Text && e.TextFocusGeneration == focus.Generation else { return false }
        compActive = focus.FocusedNode()?.EditorReadOnly != true
        compFocusGen = focus.Generation
        compCommitPending = false
        suppressedTextKey = Key.Unknown
        return text.HandleComposition(root, v, e.SelectionStart, e.SelectionLength)
      }
      case KeyboardEventKind.CompositionCandidates {
        if e.TextFocusGeneration == focus.Generation {
          text.HandleCompositionCandidates(e.Candidates, e.SelectedCandidate, e.CandidatesHorizontal)
        }
        return false
      }
      case KeyboardEventKind.CompositionCancel {
        if e.TextFocusGeneration != focus.Generation { return false }
        compCommitPending = compActive
        compActive = false
        return text.HandleCompositionCancel(root)
      }
      case _ { return false }
    }
  }

  private func repeatStillValid() bool ->
    if let t = heldTargetM.Current {
      t == focus.FocusedNode() && heldFocusGen == focus.Generation && canReceiveInput(t)
    } else { false }

  internal func Step(dt float64, nowTicks int64, root Node?, resolver Resolver,
    text TextInput, pointer PointerInput) bool {
    if !repeatStillValid() { resetRepeat() }
    if heldKey == Key.Unknown { return false }
    if skipRepeatStep {
      skipRepeatStep = false
      return false
    }
    if nextRepeatTicks != 0 {
      if nowTicks < nextRepeatTicks { return false }
      nextRepeatTicks = nowTicks + int64(Math.Ceiling(float64(Stopwatch.Frequency) / 30.0))
    } else {
      heldT += dt
      if heldT < 0.4 { return false }
      heldT = 0.4 - 1.0 / 30.0
    }
    try {
      resolver.Owner?.SetInputModifiers(heldMods)
      let d = dispatchKey(heldTargetM.Current, heldKey, heldMods, heldPlatformCode, true, true, root, resolver, text, pointer)
      if !d.Repeat { resetRepeat() }
      return d.Handled
    } catch (_ Exception) {
      resetRepeat()
      rethrow
    }
  }

  internal func RepeatDeadlineSeconds(elapsed float64 = 0.0) float64 {
    if heldKey == Key.Unknown { return Double.PositiveInfinity }
    if nextRepeatTicks == 0 { return Math.Max(0.0, 0.4 - heldT - elapsed) }
    let rem = nextRepeatTicks - Stopwatch.GetTimestamp()
    return rem <= 0 ? 0.0 : float64(rem) / float64(Stopwatch.Frequency)
  }

  internal func Reset(resolver Resolver) {
    resetRepeat()
    suppressedTextKey = Key.Unknown
    compActive = false
    compCommitPending = false
    clearButtonPress(resolver)
  }

  internal func AfterTreeUpdated(resolver Resolver) {
    ClearStalePress(resolver)
    if !repeatStillValid() { resetRepeat() }
  }

  internal func StopKeyRepeat(key Key) { if key == heldKey { resetRepeat() } }

  internal func BeginPress(resolver Resolver, n Node) bool {
    if n.Kind != NodeKind.Button || focus.FocusedNode() != n || !canReceiveInput(n) { return false }
    clearButtonPress(resolver)
    pressedBtnM = NodeMount(n)
    pressedKey = dispatchingKey
    pressedFocusGen = focus.Generation
    n.KeyboardPressed = true
    n.Pressed = true
    resolver.Invalidate(n, false)
    return true
  }

  internal func EndPress(root Node?, resolver Resolver, target Node?, activate bool) bool {
    guard let n = pressedBtnM.Current && n == target else { return false }
    let fire = activate && focus.FocusedNode() == n && pressedFocusGen == focus.Generation && canReceiveInput(n)
    clearButtonPress(resolver)
    if fire { hitActivate(root, n) }
    return true
  }

  private func resetRepeat() {
    heldTargetM = NodeMount{}
    heldKey = Key.Unknown
    heldPlatformCode = 0
    heldMods = KeyModifiers{}
    heldT = 0.0
    nextRepeatTicks = 0
    skipRepeatStep = false
  }

  private func kdr(h bool, r bool = false, s bool = true) KeyboardDispatchResult -> KeyboardDispatchResult(h, r, s)

  private func invokeKeyHandler(n Node, down bool, key Key, mods KeyModifiers,
    platformCode int32, repeat bool, editsText bool, gen int64) bool {
    guard let h = down ? InputCallbacks.KeyDown(n) : InputCallbacks.KeyUp(n) else { return false }
    let owner = CallbackDispatch.ResolveOwner(h, CellOwnership.ForCallback(n))
    let prev = owner?.BeginCallbackScope()
    var handled = false
    try {
      handled = h(KeyEvent{ Key: key, PlatformCode: platformCode, Modifiers: mods, Repeat: repeat,
        IsComposing: compActive, targetEditsText: editsText, Control: control, Generation: gen })
    } finally { owner?.EndCallbackScope(prev, handled) }
    return handled
  }

  private func canRepeat(down bool, focusGen int64, startM NodeMount, start Node) bool ->
    down && !compActive && focusGen == focus.Generation && startM.Current != nil && canReceiveInput(start)

  private func dispatchKey(target Node?, key Key, mods KeyModifiers, platformCode int32, repeat bool, down bool,
    root Node?, resolver Resolver, text TextInput, pointer PointerInput) KeyboardDispatchResult {
    guard let start = target && canReceiveInput(start) else { return KeyboardDispatchResult{} }
    let (editsText, startM) = (WindowInput.TargetEditsText(focus.FocusedNode()), NodeMount(start))
    dispatchGen++
    let gen = dispatchGen
    control.Begin(gen)
    let prevKey = dispatchingKey
    dispatchingKey = down ? key : Key.Unknown
    try {
      let focusGen = focus.Generation
      if invokeKeyHandler(start, down, key, mods, platformCode, repeat, editsText, gen) {
        return kdr(true, canRepeat(down, focusGen, startM, start), down)
      }
      if startM.Current == nil { return KeyboardDispatchResult{} }
      if !control.DefaultPrevented && focusGen == focus.Generation
        && canReceiveInput(start) && start == focus.FocusedNode() {
        let def = dispatchFocusedDefault(start, key, mods, repeat, down, root, resolver, text, pointer)
        if def.Handled { return def }
      }
      if !control.PropagationStopped && !start.FocusScopeBoundary {
        var cur = start.Parent
        while let n = cur {
          let m = NodeMount(n)
          if invokeKeyHandler(n, down, key, mods, platformCode, repeat, editsText, gen) {
            return kdr(true, canRepeat(down, focusGen, startM, start), down)
          }
          if m.Current == nil { return KeyboardDispatchResult{} }
          if control.PropagationStopped || n.FocusScopeBoundary { break }
          cur = n.Parent
        }
      }
      if control.DefaultPrevented { return kdr(false, canRepeat(down, focusGen, startM, start), down) }
      if focusGen == focus.Generation && startM.Current != nil && canReceiveInput(start)
        && down && (!compActive || key == Key.Escape)
        && key == Key.Tab && !mods.HasCtrl && !mods.HasAlt && !mods.HasSuper {
        if !repeat { focus.MoveFocus(root, resolver, !mods.HasShift) }
        return kdr(true)
      }
      if down && !compActive && mods == KeyModifiers.None && focusGen == focus.Generation {
        if let dir = DirectionalFocus.DirectionForKey(key)
          && DirectionalFocus.IsEnabled(start, focus.DirectionalFocusEnabled) {
          if focus.MoveFocus(root, resolver, dir) { return kdr(true) }
        }
      }
      if !repeat && down && !compActive && focusGen == focus.Generation {
        let isBack = (mods == KeyModifiers.None && (key == Key.BrowserBack || key == Key.GamepadB))
          || (!InputPolicy.Mac && key == Key.Left && mods == KeyModifiers.Alt)
          || (InputPolicy.Mac && key == Key.LeftBracket && mods == KeyModifiers.Super)
        if isBack && resolver.Owner?.TryNavigateBack() == true { return kdr(true) }
        let isForward = (mods == KeyModifiers.None && key == Key.BrowserForward)
          || (!InputPolicy.Mac && key == Key.Right && mods == KeyModifiers.Alt)
          || (InputPolicy.Mac && key == Key.RightBracket && mods == KeyModifiers.Super)
        if isForward && resolver.Owner?.TryNavigateForward() == true { return kdr(true) }
      }
      return KeyboardDispatchResult{}
    } finally {
      control.Finish(gen)
      dispatchingKey = prevKey
    }
  }

  private func dispatchFocusedDefault(start Node, key Key, mods KeyModifiers, repeat bool, down bool,
    root Node?, resolver Resolver, text TextInput, pointer PointerInput) KeyboardDispatchResult {
    let isActivate = key == Key.Enter || key == Key.KeypadEnter || key == Key.Select || key == Key.GamepadA
    if start.Kind == NodeKind.Button {
      if down && !compActive {
        if mods == KeyModifiers.None && (isActivate || key == Key.Space) {
          if !repeat { if isActivate { hitActivate(root, start) } else { BeginPress(resolver, start) } }
          return kdr(true)
        }
        if key == Key.Escape && pressedBtnM.Current == start {
          EndPress(root, resolver, start, false)
          return kdr(true)
        }
      } else if !down && key == Key.Space && pressedBtnM.Current == start && pressedKey == Key.Space {
        EndPress(root, resolver, start, true)
        return kdr(true, false, false)
      }
      return KeyboardDispatchResult{}
    }
    if start.Kind == NodeKind.Text && start.FocusedTextLink >= 0 && down && !compActive
      && isActivate && mods == KeyModifiers.None {
      if !repeat { TextLinks.Activate(start, start.FocusedTextLink) }
      return kdr(true)
    }
    return down && (!compActive || key == Key.Escape) && (inputSubIsTextKind(start) || start.Selectable)
      ? dispatchTextDefault(start, key, mods, repeat, root, resolver, text, pointer)
      : KeyboardDispatchResult{}
  }

  private func dispatchTextDefault(target Node, key Key, mods KeyModifiers, repeat bool,
    root Node?, resolver Resolver, text TextInput, pointer PointerInput) KeyboardDispatchResult {
    let plain = !mods.HasCtrl && !mods.HasAlt && !mods.HasSuper
    let primary = InputPolicy.Mac ? mods.HasSuper && !mods.HasCtrl && !mods.HasAlt
      : mods.HasCtrl && !mods.HasSuper && !mods.HasAlt
    let word = InputPolicy.Mac ? mods.HasAlt && !mods.HasCtrl && !mods.HasSuper : primary
    var kind TextCommandKind?
    if plain {
      if key == Key.Tab {
        if !repeat {
          if target.Kind == NodeKind.Editor && !target.EditorReadOnly && target.EditorAcceptsTab {
            text.ExecuteEditorCommand(root, resolver,
              TextCommand(mods.HasShift ? TextCommandKind.Outdent : TextCommandKind.InsertTab))
          } else { focus.MoveFocus(root, resolver, !mods.HasShift) }
        }
        return kdr(true)
      }
      if !target.Selectable && key == Key.Escape && !mods.HasShift {
        if !repeat && !pointer.CancelDrag(root) && !text.HandleCompositionCancel(root) {
          text.ExecuteEditorCommand(root, resolver, TextCommand(TextCommandKind.CancelEdit))
        }
        compActive = false
        compCommitPending = false
        return kdr(true)
      }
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
      if !target.Selectable && (key == Key.Enter || key == Key.KeypadEnter) {
        kind = target.Kind == NodeKind.Editor && !target.EditorReadOnly
          ? TextCommandKind.Insert : TextCommandKind.Submit
      }
    }
    if primary {
      kind = switch key {
        case Key.Home: TextCommandKind.MoveDocumentStart
        case Key.End: TextCommandKind.MoveDocumentEnd
        case Key.A: TextCommandKind.SelectAll
        case Key.C: TextCommandKind.Copy
        case Key.X: TextCommandKind.Cut
        case Key.V: mods.HasShift ? TextCommandKind.PastePlainText : TextCommandKind.Paste
        case Key.Z: mods.HasShift ? TextCommandKind.Redo : TextCommandKind.Undo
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
    if key == Key.Y && mods == KeyModifiers.Ctrl { kind = TextCommandKind.Redo }
    guard let cmd = kind else { return KeyboardDispatchResult{} }
    var handled = !target.Selectable
    let repeatable = cmd >= TextCommandKind.DeleteBackward && cmd <= TextCommandKind.PageDown
    if !repeat || repeatable {
      let ok = text.ExecuteEditorCommand(root, resolver,
        cmd == TextCommandKind.Insert ? TextCommand(cmd, "\n") : TextCommand(cmd, mods.HasShift))
      if target.Selectable { handled = ok }
    }
    return kdr(handled, repeatable, handled)
  }

  internal func ClearStalePress(resolver Resolver) bool {
    guard let n = pressedBtnM.Captured else { return false }
    if focus.FocusedNode() == n && pressedFocusGen == focus.Generation && canReceiveInput(n) { return false }
    clearButtonPress(resolver)
    return true
  }

  private func clearButtonPress(resolver Resolver) {
    if let n = pressedBtnM.Captured {
      n.KeyboardPressed = false
      n.Pressed = n.PointerPressCount > 0
      resolver.Invalidate(n, false)
    }
    pressedBtnM = NodeMount{}
    pressedKey = Key.Unknown
  }
}

internal enum KeyboardEventKind { Press; Release; Text; Composition; CompositionCandidates; CompositionCancel }

internal data struct KeyboardEvent {
  internal var Kind KeyboardEventKind
  internal var Key Key
  internal var Modifiers KeyModifiers
  internal var PlatformCode int32
  internal var Repeat bool
  internal var SuppressAutoRepeat bool
  internal var Text string?
  internal var SelectionStart int32
  internal var SelectionLength int32
  internal var Candidates IReadOnlyList[string]?
  internal var SelectedCandidate int32
  internal var CandidatesHorizontal bool
  internal var TextFocusGeneration int64
}

internal data struct KeyboardDispatchResult(Handled bool, Repeat bool, SuppressTextInput bool)
