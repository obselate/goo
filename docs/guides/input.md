## Coordinate systems and offsets

`PointerEvent.WindowPosition` is in logical window coordinates (top-left `(0, 0)` of the window client area). `PointerEvent.Position` is in the current handler element's border-box coordinates, inverse-transformed for rotated or scaled elements. For scroll offsets and painted bounds, see `ElementHandle.BorderBox`, `ElementHandle.ContentBox`, and `ElementHandle.ScrollOffset` in the [layout guide](layout.md#coordinate-systems-and-offsets).

## Software keyboard hints

```gsharp
TextEntry{
    InputOptions: TextInputOptions{
        Purpose: InputPurpose.Email,
        EnterAction: EnterAction.Next,
        AutofillHints: []string{"emailAddress"},
    },
}
```

- TextEntry and TextEditor pass these hints through `FocusedEditorSnapshot.InputOptions`.
- Android uses them for the keyboard and focused-field autofill.
- Hints do not restrict accepted text.
- Without options, entries request Done and multiline editors request None.
- Desktop ignores the hints except TextEntry password protection.
- Use TextEntry with `InputPurpose.Password` or `Password: true` for masked values. `InputPurpose.Password` on a TextEditor throws.

## Pointer click sequences

`PointerEvent.ClickCount` is 1, 2, or 3 on a press and its matching button release;
movement and cancellation report zero. It counts consecutive presses, saturating
at three, using the same policy as built-in text selection. A sequence requires
the same deepest interactive target and button, less than 400 ms between presses,
and less than four logical window pixels of movement on each axis. Decorative
children inside one control do not split its sequence. This is Goo normalization,
independent of OS double-click preferences or native event counts.

Leaving the movement tolerance, releasing outside the target, explicit capture
release, capture transfer to a different target, cancellation, and focus/input
reset break continuity. PreventDefault does not hide the count. A captured up
still reports its original press count; capture does not turn a drag into a click.
Mouse and pen sequences belong to their pointer contact. Touch contacts end on up,
so separate taps report one; pen proximity cancellation resets its sequence.

TextEntry and TextEditor use one click for the caret, two for a word, and three
for a logical line. A TextEntry line is its entire value. TextEditor line selection
includes the line ending. Word selection keeps grapheme clusters intact and
separates word, whitespace, punctuation, and symbol runs. Underscores belong to
words. Dragging after a double/triple click extends by whole words/lines and
preserves the original selected unit when the pointer reverses direction. Small
pointer movement within the four-pixel tolerance preserves the selection.
Applications keep control over what generic double/triple presses do.

`PointerEvent.IsFromInteractiveChild` identifies a clickable or focusable descendant
below the current handler on a routed down, move, up, or cancel path. A parent can
use it to handle decorative title content while leaving embedded controls alone.
It excludes the current handler itself; unrouted hover notifications report false.
A disabled child counts as interactive.

A `Disabled` child blocks only the click of its parents. They still get hover, pointer events,
the wheel, drops and touch scroll over it. A disabled `Portal` or focus scope blocks everything below it.

`StopPropagation()` in `OnPointerDown` stops only `OnPointerDown` of the parents. They can still get
`OnPointerDrag` and the click. `PreventDefault()` in `OnPointerDown` turns the drag off.

Call `StopPropagation`, `PreventDefault`, `Capture` and `ReleaseCapture` before the first `await` of a handler. After it, the event has ended and they throw.

## Route keyboard and focus callbacks

Every focused element with `OnClick` activates on Enter, KeypadEnter, Space, `Key.Select` (remote OK), and `Key.GamepadA` (with Escape cancel while held), except `TextEntry` and `TextEditor`. `TextEntry` (`Value == nil` uncontrolled with `DefaultValue`, `Value != nil` controlled) and `TextEditor` provide built-in editing keys and Tab behavior (`TextEditor.AcceptsTab` defaults to `true`; set it to `false` when Tab should move focus in forms).

```gsharp
controller.UseTabs = false
controller.IndentWidth = 2
controller.TabWidth = 8

TextEditor{ Controller: controller, AcceptsTab: true }
```

Handle keyboard shortcuts in `OnKeyDown` or `OnKeyUp` (`Func[KeyEvent, bool]?`) with `event.Is(key, modifiers, repeat)`:

```gsharp
OnKeyDown: e -> {
    if e.Is(Key.S, KeyModifiers.Primary | KeyModifiers.Shift) {
        SaveAs()
        return true
    }
    return false
}
```

`KeyModifiers` is a 1-byte flags struct combined with `|` (`KeyModifiers.None`, `KeyModifiers.Alt`, `KeyModifiers.Shift`, `KeyModifiers.Ctrl`, `KeyModifiers.Super`, `KeyModifiers.Primary`). Read held flags through `HasAlt`, `HasShift`, `HasCtrl`, `HasSuper`, and `HasPrimary`. `event.Is(...)` checks physical `Key`, exact `Modifiers`, skips active IME composition, and skips repeats unless `repeat: true` is passed.

Cross-platform `Key` covers standard keyboard, navigation (`BrowserBack`, `BrowserForward`, `BrowserRefresh`, `BrowserSearch`), media (`MediaPlayPause`, `MediaPlay`, `MediaPause`, `MediaStop`, `MediaNext`, `MediaPrevious`, `MediaRewind`, `MediaFastForward`), remote (`Select`), and gamepad (`GamepadA` through `GamepadThumbRight`) keys. Unmapped host keys deliver `Key.Unknown` with `KeyEvent.PlatformCode` set to the native host code (Android `Keycode`, desktop SDL scancode, or `0` when unavailable). Custom hosts pass platform codes through `PlatformInput.KeyPress(key, modifiers, platformCode)` and `KeyRelease(key, modifiers, platformCode)`.

`window.Input.Modifiers` reports the event being dispatched, including pointer and keyboard clicks. Outside dispatch, including accessibility activation, it reports the last known state. `window.Input.PointerPosition` and `PointerButtons` read the live pointer without subscribing `Build` to it.

`window.Input.EditsText` reports a focused editable TextEntry, editable TextEditor, or generic `TextIme` client. `KeyEvent.TargetEditsText` captures that state at dispatch. Root navigation handlers must skip text-editing targets. Use `window.Input.SelectedText` for cross-element selectable `Text`, `window.Input.Selection` and `SetSelection` for selection, `window.Input.Execute` for text commands, `window.Input.MoveFocus` for traversal, and `window.Input.ClearFocus` to blur. Host injection and composition live on `Goo.Embedding.PlatformInput.For(window)`.


Movement and deletion repeat. Clipboard, history, submit, Tab and Escape do not. Shift extends movement selection. Ctrl is the primary and word modifier on Windows and Linux. On macOS, Command is primary and Option moves or deletes words. Primary+A/C/X/V/Z selects all, copies, cuts, pastes and undoes. Primary+Shift+Z and Ctrl+Y redo.

For a focused TextEntry or TextEditor, unmodified Escape cancels a drag, then
composition. After that it changes nothing, and `OnKeyDown` of the parents gets the key. To undo
a single-line edit on Escape, run `TextCommandKind.CancelEdit`.

Key press dispatch order: Escape closes an open `PopupWindow`, also a tooltip, or else dismisses the topmost `Portal` (when not composing), then `window.Input.PreviewKeyPressed` runs (returning `true` consumes the key, also in modal scopes), then `window.Input.KeyPressed` runs (when no modal scope exists). Next, focused-leaf `OnKeyDown` runs (returning `true` marks handled, suppresses direct text input, stops bubbling, and enables key repeat). Next, built-in activation of elements with `OnClick` and text editing run unless `PreventDefault()` was called. Next, ancestor `OnKeyDown` bubbles up to the `FocusScope` boundary unless `StopPropagation()` was called. Then `Tab` / `Shift+Tab` traversal, directional focus, and the Back and Forward keys run unless `PreventDefault()` was called. Finally, a key that nothing handled can activate a `Window.MenuBar` shortcut (when no modal scope exists). Preedit and IME commits remain text input. `KeyEvent.IsComposing` reports active preedit so callbacks can leave its keys to the IME. Repeated callbacks report `Repeat: true`.

Preventing a key's default does not stop its key down callbacks from repeating while held.

Pointer, keyboard, text, and native focus changes share an ordered ingress queue.
Input injected from an input callback runs after the current event finishes.
Synchronous nested focus callbacks preserve the outer event's cancellation
controls. Controls expire when their dispatch finishes and cannot cancel work
after an asynchronous continuation. The exception of a failing callback goes to
`Cell.OnError`. When no `Cell` takes it, it propagates after terminal pointer, drag, or
focus cleanup, and its input event is not replayed.
`PlatformInput.KeyRelease(key, modifiers)` preserves modifiers still held on release.

Use `window.Input.Execute(TextCommand)` for focused text actions and clipboard access. `Paste` without `Text` reads the clipboard. Supplied paste text keeps `Paste` command interception and its separate undo group. `CancelEdit` restores a TextEntry's value from when it gained focus, reports the change, and blurs it. `CancelComposition` remains a separate action. `TextEditorController.Execute` runs the same commands on its mounted editor, also without focus. Copy, Cut and Paste without `Text` need a mounted editor. Cut keeps the text when the clipboard fails, and a `ReadOnly` editor refuses edits. `TextEditor.OnCommand` runs before each command of the editor and its controller. Return `true` to skip the default behavior. `Execute` returns `true` when the command ran or `OnCommand` handled it.

`SelectWord` and `SelectLine` act at the caret, or at an explicit `TextCommand.Position`.
They work through `window.Input.Execute` for either text primitive and through
`TextEditorController.Execute` for an editor. `ExtendSelection` preserves the anchor.
Mouse selection uses the same core operations.

An editable editor uses `InsertTab` for Tab and `Outdent` for Shift+Tab.
`UseTabs` selects literal tabs or spaces. `IndentWidth` sets the space indentation
level and its insertion stops. `TabWidth` sets displayed tab stops without changing
document text. All three settings are per controller. Their defaults preserve
literal tabs and four-column indentation and display.

With no selection, `InsertTab` inserts a literal tab or enough spaces to reach the
next indentation stop. With a selection, `InsertTab` and `Indent` add one level to
every affected logical line. `Outdent` removes leading mixed tab and space
indentation through one indentation stop. A selected range ending at the next
line's start excludes that next line. Each action is one undo step. Source tabs
remain one character for selection, clipboard, caret, and hit testing. Single-line and read-only controls use focus traversal.

Middle-click primary-selection paste and a text context menu are not supported.
Triple-click in a TextEntry selects its whole value, not a wrapped visual line.

Call `window.Input.MoveFocus(true)` or `MoveFocus(false)` for explicit forward or backward traversal. `ElementHandle.Activate()` clicks any element with `OnClick`, as Enter and Space do on the focused one.

A focus transfer updates the old and new `Focused` states first, then routes `OnBlur` from the old element to its parents and `OnFocus` from the new element to its parents. These lifecycle callbacks cannot cancel the transfer. `FocusEvent.StopPropagation()` only skips the remaining ancestors. A reentrant focus request from `OnBlur` or `OnFocus` wins over the superseded transfer.

Set `Focusable: true` on a generic Element. `Button`, `TextEntry`, `TextEditor`, selectable text, text with links, and elements with `AutoFocus` are focusable by default; explicitly setting `Focusable: false` removes them from keyboard focus. `AutoFocus` works once, when the element mounts and nothing else holds focus. When the window gets the focus back, the element that had it before gets it again. Calls to `window.Input.MoveFocus` visit enabled, visible focusables in depth-first tree order and wrap at the ends. An unprevented primary pointer press focuses the deepest focusable element in its hit route. `ElementHandle.Focus()` and `ElementHandle.Blur()` use the same mounted, visible, enabled eligibility rules.

## Directional focus navigation

Opt into spatial arrow-key focus navigation for a whole window with `Window.Input.DirectionalFocus` or for one subtree with `Element.FocusNavigation`:

```gsharp
// Enable across the window
window.Input.DirectionalFocus = true

// Or opt in or out per subtree and override neighbors where geometry is ambiguous
Column{
    FocusNavigation: FocusNavigation{ Directional: true },
    Button{ Handle: top, FocusNavigation: FocusNavigation{ Down: target }, Children: []Blob{ Text("Top") } },
    Button{ Handle: target, Children: []Blob{ Text("Target") } },
}
```

- Call `window.Input.MoveFocus(FocusDirection)` (`Up`, `Down`, `Left`, `Right`) to move focus spatially at any time, even when arrow-key auto-routing is off.
- When directional focus is enabled, unhandled unmodified `Up`, `Down`, `Left`, and `Right` key-downs (including repeats from TV remotes and gamepads) move focus to the nearest eligible element in that direction.
- Focused control `OnKeyDown` handlers, `PreventDefault()`, and built-in `TextEntry`/`TextEditor` arrow navigation run first and keep their own arrow behavior.
- Nearest ancestor `FocusNavigation.Directional` (`true` or `false`) overrides `Window.Input.DirectionalFocus` for its subtree without creating a Tab trap.
- `FocusNavigation.Up`, `Down`, `Left`, and `Right` override geometry when the target handle is mounted, focusable, visible, enabled, and inside the active `FocusScope`, falling back to geometry otherwise.
- Directional focus respects active `FocusScope` boundaries, scrolls off-screen targets into view, and focuses the scope's `AutoFocus` element or first eligible focusable when nothing is focused yet.

## Back and Forward navigation

Register cross-platform Back and Forward handlers on a window with `Window.RegisterNavigation`:

```gsharp
using let nav = window.RegisterNavigation(NavigationHandler{
    CanGoBack: () -> history.CanGoBack,
    OnBack: () -> history.Back(),
    CanGoForward: () -> history.CanGoForward,
    OnForward: () -> history.Forward(),
    OnBackProgress: p -> SetPreview(p.Edge, p.Progress),
    OnBackCancelled: () -> ClearPreview(),
})
```

- Handlers dispatch in LIFO registration order. Disposing the returned registration unregisters it. Omitting `CanGoBack` or `CanGoForward` treats a supplied `OnBack` or `OnForward` callback as always available.
- Open dismissible `Portal` overlays and popups take precedence over registered Back handlers. Active modal focus scopes block Forward navigation.
- Query and invoke navigation imperatively with `window.CanNavigateBack`, `window.CanNavigateForward`, `window.TryNavigateBack()`, and `window.TryNavigateForward()`.
- Built-in Back triggers: `Key.BrowserBack`, `Key.GamepadB`, unhandled `PointerButton.Back`, `Alt+Left` (Windows/Linux), `Cmd+[` (macOS), and Android system or predictive back.
- Built-in Forward triggers: `Key.BrowserForward`, unhandled `PointerButton.Forward`, `Alt+Right` (Windows/Linux), and `Cmd+]` (macOS).
- `OnBackProgress` receives `BackGestureProgress` (`Progress` in `0..1`, `Edge` as `BackSwipeEdge`, `TouchX`, `TouchY`) during Android API 34+ predictive back gestures, followed by `OnBack` on commit or `OnBackCancelled` on cancel.

## Project visible focus to a descendant

```gsharp
Container() {
  .Handle: owner,
  .Focusable: true,
  .FocusTarget: activeRow,
  Container{ Handle: activeRow, FocusStyle: Style{ BasedOn: focusRing } },
}
```

`FocusTarget` adds the focused owner's visible focus state to one mounted,
enabled, visible descendant. The descendant resolves its own `FocusStyle`
without becoming focusable. The owner keeps keyboard focus and its own focus
style. Pointer focus does not show the projected style unless the owner's normal
focus-visible rules require it.

Call `owner.SetFocusTarget(nextRow)` on the UI thread to move the indication
without rebuilding. Only the old and new targets are restyled. Normal inherited
style changes can also restyle their children. The next owner rebuild restores
its declared `FocusTarget`. An unmounted target is retained and receives the
indication when it mounts again. A target outside the owner's descendants is
ignored. Blur clears the indication.

`ElementHandle.IsFocusVisible` reports direct or projected visible focus. It
returns false when unmounted. Projection does not route focus callbacks or change
accessibility focus. Set `AccessibilityRelationships.ActiveDescendant` separately.
An active descendant alone does not enable projection.

## Mounted focus scopes

Use `Portal{FocusScope: FocusScopeOptions(modal: true), ...}` for modal overlays, or set `FocusScope` directly on `Container`, `Row`, or `Column`. For an imperative scope, call
`ElementHandle.FocusScope(FocusScopeOptions)` in `Mounted` and call `Close(restoreFocus)` or `Dispose()`
in `Unmounting`. The root must be visible and enabled. On the next stable
input/tree update, Goo uses the eligible `InitialFocus` handle, an `AutoFocus`
descendant, the first descendant tab stop, or a focusable root when no child accepts
focus. Tab and explicit `window.Input.MoveFocus(forward)` calls wrap within the top scope and skip the scope
root unless it is the fallback or sets `Focusable: true`. Editable multiline editors keep Tab for indentation.

`Modal: true` blocks input and accessibility outside the latest modal scope and
any nonmodal scopes opened after it. This lets menus and submenus remain usable
inside a dialog. The accessibility tree omits other background subtrees. Global
`window.Input.KeyPressed` callbacks are suspended while a modal scope exists. Routed
keyboard, pointer, wheel, and focus callbacks stop at scope boundaries.
Nonmodal scopes contain sequential focus and permit outside input; their widget
supplies outside-click dismissal.

Opening order chooses the active scope. `FocusScope.Order` can order sibling
overlays under the same parent; it does not move elements between parents or
change clipping. Disposal, removal, hiding, or disabling a scope root closes its
registration. Closing an underlying scope preserves the top scope and repairs its
restoration target. `RestoreFocus` defaults to true and restores the prior target
only if it remains eligible in the same window and focus has not explicitly moved
to another eligible target outside the closing scope. Restoration runs after the tree
is stable and waits while native focus is absent or an owned native modal blocks
the window. Disposing the window closes all scopes without restoring focus.

## Receive generic text and IME input

A focusable `Element` can opt into `TextIme` (`OnInput`, `OnComposition`, `OnCompositionCancel`, and `OnCandidates`). Committed text and composition offsets use UTF-16. Invalid or surrogate-splitting composition selections are delivered as the empty range. Candidate snapshots are read-only and use `SelectedCandidate = -1` when native selection is invalid.

`PlatformInput.CommitText` reports success when it delivers nonempty text to a focused generic `TextIme.OnInput` callback, even if that callback changes focus. A focused generic element without `TextIme.OnInput` does not accept committed text.

Callbacks run only for the currently focused, enabled, visible client. Queued text is bound to the focus generation that received it, so it is discarded after a focus transfer, including a transfer back to the original element. `TextEntry` and `TextEditor` run their default behavior before these observers. They take the text themselves, so `OnInput` on them throws. Use `OnChange`. Goo provides no candidate UI; applications own candidate presentation.

## Receive pointer lifecycle and pressure input

`PointerDragEvent.Delta` is the change from the previous pointer sample. On `GesturePhase.Started`, it excludes movement before the threshold was crossed. `Translation` includes movement from the press position.

`OnPointerEnter` and `OnPointerLeave` are sparse, non-bubbling lifecycle callbacks. They run only for mouse hover-route changes. Goo sends leaves from the old route leaf to root, then enters from the new route root to leaf. Shared route ancestors receive neither callback. Removal, disable, hidden state, focus loss, and transformed hit routes use the same order.

`PointerEvent.IsPrimary` is true for the mouse and the first active touch or pen contact in a device-type sequence. The primary contact stays primary through its up callback. Goo does not promote another held contact during that sequence.

`PointerEvent.Pressure` is normalized to the inclusive range from 0 to 1. Mouse pressure is 1 only while the primary button is held and 0 otherwise. Touch samples every SDL down, move, and up event. Pen samples its latest pressure-axis value on the next down, move, up, or pen-button event. A pressure-axis event alone emits no `PointerMove`. A pen proximity-out clears that pen's sampled pressure. Goo does not coalesce movement or expose tilt, twist, contact geometry or raw history. Shared recognizers participate through the gesture arbitration contract below.

## Transfer data within a Goo window

Attach an optional `DragSource` or `DropTarget` descriptor to an `Element`. Goo records a source candidate after an unclaimed primary press. It calls `DragSource.Create` once when the Euclidean distance from the press point reaches `window.Input.DragStartDistance` layout units (8 by default). Touch contacts start at four logical pixels. Returning null rejects the drag and preserves normal click behavior. Returning `DragData` captures the initiating pointer and suppresses its click.

`DragData.AllowedEffects` must contain `Copy`, `Move`, or both. A target query accepts by returning an allowed effect. When it returns `Copy | Move` and both are allowed, Goo uses `Move`. Goo hit-tests independently of source capture, honors clipping and transforms, and walks from the deepest target to its ancestors. It queries again when pointer modifiers change, after input-affecting tree updates, and immediately before release. A target with no `Changed` callback can accept a no-op drop through `Query`.

Pass `true` as the third `DropTarget` constructor argument when a target must own the hovered area even if it rejects the drag. `StopAncestorRouting` then prevents a parent target from accepting that rejected drop while the child remains mounted and enabled. The default is `false`; both in-window and native file-drop routing use the same rule.

The selected target receives `Enter`, `Move`, `Leave`, and `Drop` snapshots through `Changed`. Positions are current target-local and logical-window coordinates. A successful `Drop` remains successful when its callback removes or reparents the target or source. Goo makes no further callback to a detached owner.

Call `Goo.Embedding.PlatformInput.For(window).CancelDrag()` to cancel the session, and bind Escape explicitly when desired. Pointer cancellation, focus loss, window close, source removal or disablement, and a callback exception that no `OnError` takes also cancel it. Internal termination and capture cleanup run once. `DragSource.End` runs once for every drag, also when its source is already removed. Goo strongly retains the payload through `End`, then releases it. Goo never calls `Dispose` on consumer payloads. Callback cleanup preserves the original exception.

Use `Goo.Embedding.PlatformInput.For(window).BeginDrag(sourceHandle)` to start the same lifecycle
without a pointer. `UpdateDrag(targetHandle, modifiers)` selects an explicit
mounted target and negotiates from it through its ancestors. `DropDrag()` queries
the target again, delivers the drop, and terminates the session. `CancelDrag()`
cancels either kind of drag. These methods return whether the operation succeeded.
Bind them with ordinary `OnKeyDown` callbacks. The consumer chooses target
navigation and key assignments. Handle targets must belong to the same window.

A drag started through `BeginDrag` uses element centers for event positions and
reports `IsPointer: false` in start/target events. It does not press, capture, or
move a pointer. PointerId and Device are not meaningful for that session. It shares
target negotiation, modifiers, cancellation, and cleanup with pointer drags. A
second drag cannot start while a drag or pointer press is active. Only one in-app
drag can be active per window. Goo provides no visual drag preview or automatic
scrolling.

### Native MIME and file drops

Enable OS drag-and-drop declaratively on any mounted `DropTarget` using `AcceptFiles: true` (for external OS files) and/or `Formats` (exact MIME types). Goo automatically registers and unregisters native drop targets as `DropTarget` elements mount and unmount. On Windows in C#, mark `Main` with `[STAThread]` so OLE drag-and-drop initializes on an STA thread.

```gsharp
let data = TransferData(
  []TransferRepresentation{
    TransferRepresentation("text/plain;charset=utf-8",
      ReadOnlyMemory[uint8](Encoding.UTF8.GetBytes("Hello")))
  },
  Array.Empty[Uri]()
)
let source = DragSource((_ DragStartEvent) ->
  DragData("selection", DragEffect.Copy | DragEffect.Move){ Transfer = data })

let target = DropTarget(
  e -> e.Data.OfferedFormats.Count > 0 ? DragEffect.Copy : DragEffect.None,
  e -> {
    if e.Kind == DragEventKind.Drop {
      if let transfer = e.Data.Transfer {
        // Read transfer.Uris or transfer.Representations
      }
    }
  }
){ AcceptFiles = true, Formats = []string{"text/plain;charset=utf-8", "image/png"} }
```

- During drag preview (`Enter` / `Move`), `e.Data.OfferedFormats` lists the offered formats while `e.Data.Transfer` has no data until the drop completes. `e.IsPreview` is true for these callbacks.
- On `Drop`, `e.Data.Transfer` carries owned snapshots of `Representations` and `Uris`. Captured data stays valid after the drag or window closes.
- Only a held primary mouse drag can leave the window. Keyboard drags stay in Goo.
- Limits are 128 formats, 64 MiB total, 16 MiB per text format, 1 MiB of URI text, and 4096 local file references.

| Host | Native support |
| --- | --- |
| Wayland v3 with Goo's SDL | MIME and file ingress, MIME drag-out, Copy and Move negotiation. |
| Windows | MIME and file ingress, MIME drag-out, Copy and Move negotiation (requires STA main thread). |
| macOS | MIME and file ingress, MIME drag-out, Copy and Move negotiation. |
| Android, closed or embedded windows | None. |

## Composite Tab stops

`Element.TabStop` defaults to `true`. Set it to `false` on focusable children of a
composite widget to exclude them from sequential Tab navigation while preserving
pointer, `ElementHandle.Focus()`, and accessibility focus. Keep one enabled child
as the tab stop and move focus explicitly for arrow-key navigation.

## Scroll nested and transformed content

Wheel input preserves fractional deltas and platform scroll scaling. `window.Input.WheelScrollScale` adjusts that distance (1 by default, at most 10). The innermost scroller that can move takes the first notch and keeps the wheel turn, also at its edge or when another scroller slides under the pointer. A scroller already at its edge does not take a turn, so a new turn there scrolls its ancestors. A turn ends after 400 ms without wheel input or when the pointer moves six logical window units. Horizontal and vertical turns are separate. A disabled child receives no wheel callback, but enabled ancestors can handle and scroll under the pointer, as for hover and pointer events. Scrolling does not cross portal or active focus-scope boundaries. `PreventDefault()` suppresses the default scroll operation.

Primary touch begins a pan after eight logical window units when pointer callbacks, capture, text selection, or drag-and-drop have not claimed the interaction. Panning cancels the pending press and click, follows the pointer directly in each scroller's transformed local coordinates, and passes unused movement to ancestors. Recent movement can continue as bounded momentum after release. A new scroll action, input reset, or reduced-motion preference stops momentum. `window.Input.SmoothScrolling = false` turns off animated scrolling and touch momentum. Reduced motion also makes ordinary scroll targets immediate on the next frame.

`ElementHandle.ScrollIntoView()` uses the usable viewport, including reserved scrollbar gutters. Scroll interpolation and momentum run on the owning UI thread through the existing frame clock.

## Participate in touch gesture arbitration

```gsharp
let pan = PanGesture(OnPan)
let surface = Container{Gestures: []GestureRecognizer{pan}}
surface.Handle = ElementHandle()
```

You can create the recognizers (`PanGesture`, `TransformGesture`, `LongPressGesture`, `DoubleTapGesture`) in `Build`. A running gesture goes on with the callback of the newest `Build`, while the type, the place in the list and the settings of its recognizer stay the same. Core manages one session per owner and interaction.

| Rule | Behavior |
| --- | --- |
| Winner | The deepest owner wins. Declaration order breaks a same-owner tie. |
| Default action | A same-owner recognizer wins a tie with scrolling or drag/drop. Deeper defaults keep their region. |
| Threshold | Scroll starts at eight logical units. Touch drag/drop starts at four. |
| Capture | Raw Capture or PreventDefault takes precedence. |
| Stable ownership | A later contact cannot steal a winning interaction. |
| Completion | Suppress losing clicks, selection drags and drops. |
| Cancellation | Native cancel, focus loss, owner loss, replacement and callback failure terminate once. |
| Explicit cancel | `ElementHandle.CancelGestures()` cancels its sessions without replay. |
| Touch editor | Defer caret placement until an unclaimed tap release. Mouse selection stays unchanged. |

Use `window.Input.Selection` to read effective positions and affinities.
Use `window.Input.SetSelection(TextSelection)` to preserve affinities and normalize grapheme boundaries.

## Use shared recognizers

```gsharp
import Goo

let navigation = TransformGesture(OnViewportGesture)
let surface = Container{Gestures: []GestureRecognizer{navigation}}
```

Reference `Goo`. Gesture recognizers live in the `Goo` namespace.
Keep one TransformGesture for combined pan, pinch and rotation.

| Recognizer | Behavior |
| --- | --- |
| `PanGesture` | Starts after eight logical units. It adds no inertia. |
| `TransformGesture` | Pans with one contact. A second contact adds scale and clockwise rotation. |
| `LongPressGesture` | Starts after 500 ms within eight logical units. Movement can continue after acceptance. |
| `DoubleTapGesture` | Requires two complete taps within 400 ms and four logical units. It defers the first click. |

- Events use Started, Changed, Completed and Canceled phases.
- Transform scale starts at 1. Rotation uses radians.
- Lifting either transform contact ends the gesture. Remaining held contacts stay suppressed.
- `GestureSource.Trackpad` carries SDL's scale-only pinch stream without fake contacts.
- Trackpad rotation reports `RotationRadians == nil`. Contact rotation supplies radians.
- The trackpad anchor is the mouse pointer position at gesture start, not a contact centroid.
- SDL 3.4 cannot distinguish a normal trackpad end from native cancellation.



## Position a custom IME

A focused generic text client can call `ElementHandle.SetTextInputArea` with a
finite, nonnegative logical-window rectangle. Goo floors the origin and ceils the
far edge. It passes cursor offset zero to the native IME.
The call returns false for unmounted, unfocused, built-in, closed-window,
nonparticipating or native-IME-unavailable elements. Invalid and out-of-range rectangles throw.
