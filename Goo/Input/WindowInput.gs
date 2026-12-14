package Goo

import Goo.Embedding
import System

/// Provides owner-thread live pointer, modifier, keyboard, focus, and text-editing operations for one window.
/// Reactive getters subscribe the reading Cell in Build. PointerPosition and PointerButtons are non-reactive snapshots.
public sealed class WindowInput {
  private let owner Window
  private let input InputCoordinator
  private let resolver Resolver

  internal init(owner Window, input InputCoordinator, resolver Resolver) {
    this.owner = owner
    this.input = input
    this.resolver = resolver
  }

  /// Gets the last known pointer position in layout coordinates, or nil when no pointer position is active.
  /// Non-reactive: reading this property in Build does not subscribe the Cell to pointer motion.
  public prop PointerPosition Point? {
    get {
      owner.RequireUiThreadForInput("WindowInput.PointerPosition")
      return input.CurrentPointerPosition()
    }
  }

  /// Gets the currently pressed pointer buttons as a non-reactive snapshot.
  /// Reading this property in Build does not subscribe the Cell to pointer button changes.
  public prop PointerButtons PointerButtons {
    get {
      owner.RequireUiThreadForInput("WindowInput.PointerButtons")
      return input.CurrentPointerButtons()
    }
  }

  /// Gets the modifiers of the current input event, or the last known state outside dispatch.
  /// Reading this property in Build subscribes the owning Cell to modifier changes.
  public prop Modifiers KeyModifiers {
    get -> owner.TrackWindowValue(&owner.trackedModifiers, owner.CurrentModifiers)
  }

  /// Enables animated scrolling and touch momentum. The default is true.
  public prop SmoothScrolling bool {
    get -> owner.SmoothScrollingInternal
    set(value) { owner.SmoothScrollingInternal = value }
  }

  /// Scales the platform wheel distance for this window. The default is 1.
  public prop WheelScrollScale float64 {
    get -> owner.WheelScrollScaleInternal
    set(value) { owner.WheelScrollScaleInternal = value }
  }

  /// Sets the Euclidean distance in layout units a pressed mouse or pen pointer must move before a drag source starts a drag.
  /// Touch contacts start at 4 layout units. The default is 8.
  public prop DragStartDistance float64 {
    get -> owner.DragStartDistanceInternal
    set(value) { owner.DragStartDistanceInternal = value }
  }

  /// Reports whether the focused element accepts text editing.
  /// Reading this property in Build subscribes the owning Cell to changes.
  public prop EditsText bool {
    get {
      owner.PlatformInputHost.requireThread()
      return owner.TrackWindowValue(&owner.trackedEditsText, TargetEditsText(input.FocusedNode()))
    }
  }

  /// Gets the effective selection and endpoint affinities, or nil without a text selection.
  /// Reading this property in Build subscribes the owning Cell to changes.
  public prop Selection TextSelection? {
    get {
      owner.PlatformInputHost.requireThread()
      return owner.TrackWindowValue(&owner.trackedSelection, input.EditorSelection())
    }
  }

  /// Gets the currently selected unmasked text, or an empty string without a selection.
  /// Reading this property in Build subscribes the owning Cell to changes.
  public prop SelectedText string {
    get {
      owner.PlatformInputHost.requireThread()
      return owner.TrackWindowValue(&owner.trackedSelectedText, input.SelectedText())
    }
  }

  /// Occurs for each physical key press before focused-element routing.
  public event KeyPressed Action[Key, KeyModifiers] {
    add { owner.AddKeyPressed(value) }
    remove { owner.RemoveKeyPressed(value) }
  }

  /// Occurs before KeyPressed and focused-element routing, including in modal scopes.
  /// Return true to consume the key and stop later preview handlers.
  public event PreviewKeyPressed Func[Key, KeyModifiers, bool] {
    add { owner.AddPreviewKeyPressed(value) }
    remove { owner.RemovePreviewKeyPressed(value) }
  }

  /// Selects effective UTF-16 offsets, expanding ranges to whole grapheme clusters.
  /// Selection direction and composing ranges remain independent.
  public func SetSelection(start int32, end int32) bool {
    owner.PlatformInputHost.requireInput()
    try { return input.SetEditorSelection(owner.Tree, start, end) }
    finally { owner.PlatformInputHost.finish() }
  }

  /// Selects effective UTF-16 positions while preserving endpoint affinities.
  /// Grapheme normalization and composition use the same rules as the offset-only overload.
  public func SetSelection(selection TextSelection) bool {
    owner.PlatformInputHost.requireInput()
    try { return input.SetEditorSelection(owner.Tree, selection) }
    finally { owner.PlatformInputHost.finish() }
  }

  /// Executes shared navigation, editing, clipboard, submit, or entry CancelEdit behavior.
  /// Paste without Text reads the clipboard. Supplied paste text retains interception and undo grouping.
  public func Execute(command TextCommand) bool {
    owner.PlatformInputHost.requireInput()
    try { return input.ExecuteEditorCommand(owner.Tree, resolver, command) }
    finally { owner.PlatformInputHost.finish() }
  }

  /// Moves focus in retained tree order, independent of editor indentation.
  /// @param forward True to move to the next focusable element; false to move to the previous one.
  public func MoveFocus(forward bool = true) bool {
    owner.PlatformInputHost.requireInput()
    try { return input.MoveEditorFocus(owner.Tree, resolver, forward) }
    finally { owner.PlatformInputHost.finish() }
  }

  /// Clears focus and cancels transient composition.
  public func ClearFocus() {
    owner.PlatformInputHost.requireThread()
    try { input.ClearEditorFocus(resolver) }
    finally { owner.PlatformInputHost.finish() }
  }

  shared {
    internal func TargetEditsText(target Node?) bool {
      guard let node = target else { return false }
      return canReceiveInput(node) && ((node.Kind == NodeKind.Entry || node.Kind == NodeKind.Editor) && !node.EditorReadOnly
        || node.Kind != NodeKind.Entry && node.Kind != NodeKind.Editor && TextInputCallbacks.TextInput(node) != nil)
    }
  }
}
