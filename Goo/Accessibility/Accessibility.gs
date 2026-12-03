package Goo

import System
import System.Collections.Generic

/// Selects the semantic role exposed to an accessibility adapter.
public enum AccessibilityRole {
  Auto; None; Generic; Text; Button; TextInput; TextEditor; Image; Checkbox; Radio; Switch;
  Slider; SpinButton; ScrollBar; ProgressBar; Group; List; ListItem; Menu; MenuItem;
  TabList; Tab; Dialog; Alert; Heading; Link; Tree; TreeItem; Grid; GridCell; Row;
  ColumnHeader; RowHeader; ComboBox; SearchBox; Status; Custom;
  /// A divider that can expose focus and a numeric range when adjustable.
  Separator;
  /// The content associated with a tab.
  TabPanel;
  /// A group of related commands.
  Toolbar;
  /// Contextual help for another element.
  Tooltip;
}

/// Describes a checkable widget state.
public enum AccessibilityChecked { Unspecified; False; True; Mixed }

/// Selects a widget orientation.
public enum AccessibilityOrientation { Unspecified; Horizontal; Vertical }

/// Selects the announcement priority for a live region.
public enum AccessibilityLive { Off; Polite; Assertive }

/// Selects a command routed from an accessibility adapter.
public enum AccessibilityAction {
  Focus; Activate; SetValue; SetSelection; Increment; Decrement; Select; Deselect; Expand;
  Collapse; Scroll; Blur; ScrollIntoView;
}

/// Identifies one semantic node by its stable Value for one mounted Window lifetime.
public data struct AccessibilityId(Value int64) { }

/// Reports logical scroll offsets, targets, limits, and viewport dimensions.
public data struct AccessibilityScrollInfo {
  /// Gets the current horizontal offset.
  public prop X float64 { get; init; }
  /// Gets the current vertical offset.
  public prop Y float64 { get; init; }
  /// Gets the horizontal animation target.
  public prop TargetX float64 { get; init; }
  /// Gets the vertical animation target.
  public prop TargetY float64 { get; init; }
  /// Gets the maximum horizontal offset.
  public prop MaximumX float64 { get; init; }
  /// Gets the maximum vertical offset.
  public prop MaximumY float64 { get; init; }
  /// Gets the untransformed viewport width.
  public prop ViewportWidth float64 { get; init; }
  /// Gets the untransformed viewport height.
  public prop ViewportHeight float64 { get; init; }
}

/// Describes one range value exposed by a semantic widget.
public class AccessibilityValue {
  private var frozenOwner Type?
  private var now float64?
  private var minimum float64?
  private var maximum float64?
  private var text string = ""

  internal func Freeze(owner Type) { frozenOwner ??= owner }

  private func CheckMutable() {
    if let owner = frozenOwner {
      throw InvalidOperationException(owner.Name + " modified after it was returned to Goo")
    }
  }

  private func setNumber(ref field float64?, value float64?, name string) {
    CheckMutable()
    field = validateOptionalNumber(value, name)
  }

  /// Gets the current numeric value, when one exists.
  public prop Now float64? { get -> now set -> setNumber(&now, value, "Now") }
  /// Gets the minimum numeric value, when one exists.
  public prop Minimum float64? { get -> minimum set -> setNumber(&minimum, value, "Minimum") }
  /// Gets the maximum numeric value, when one exists.
  public prop Maximum float64? { get -> maximum set -> setNumber(&maximum, value, "Maximum") }
  /// Gets the localized value text, when one exists.
  public prop Text string {
    get -> text
    set {
      CheckMutable()
      text = requireString(value, "Text")
    }
  }

  /// Initializes an empty range value.
  public init() { }

  internal func Validate() {
    if let low = minimum, let high = maximum {
      if low > high { throw ArgumentException("Minimum cannot exceed Maximum") }
    }
    if let current = now {
      if let low = minimum && current < low { throw ArgumentException("Now is below Minimum") }
      if let high = maximum && current > high { throw ArgumentException("Now is above Maximum") }
    }
  }
}

internal enum AccessibilityRelationSlot {
  LabelledBy = 0; DescribedBy = 1; Controls = 2; Owns = 3; FlowTo = 4; ErrorMessage = 5
}

/// Defines stable mounted-element relationships for one semantic declaration.
public class AccessibilityRelationships {
  shared {
    internal const SlotCount int32 = 6
    private let SlotNames []string = []string{ "LabelledBy", "DescribedBy", "Controls", "Owns", "FlowTo", "ErrorMessage" }
  }

  private var frozenOwner Type?
  private let slots [][]ElementHandle
  private var activeDescendant ElementHandle?

  internal func Freeze(owner Type) { frozenOwner ??= owner }

  private func CheckMutable() {
    if let owner = frozenOwner {
      throw InvalidOperationException(owner.Name + " modified after it was returned to Goo")
    }
  }

  private func setSlot(slot int32, value []?ElementHandle) {
    CheckMutable()
    slots[slot] = cloneHandles(value, SlotNames[slot])
  }

  /// Gets or sets the elements that label this element.
  public prop LabelledBy []ElementHandle { get -> copyValues(slots[0]) set -> setSlot(0, value) }
  /// Gets or sets the elements that describe this element.
  public prop DescribedBy []ElementHandle { get -> copyValues(slots[1]) set -> setSlot(1, value) }
  /// Gets or sets the elements controlled by this element.
  public prop Controls []ElementHandle { get -> copyValues(slots[2]) set -> setSlot(2, value) }
  /// Gets or sets the elements owned by this element.
  public prop Owns []ElementHandle { get -> copyValues(slots[3]) set -> setSlot(3, value) }
  /// Gets or sets the next logical reading targets for this element.
  public prop FlowTo []ElementHandle { get -> copyValues(slots[4]) set -> setSlot(4, value) }
  /// Gets or sets the elements that describe a current error.
  public prop ErrorMessage []ElementHandle { get -> copyValues(slots[5]) set -> setSlot(5, value) }
  /// Gets or sets the active descendant, when one is mounted.
  public prop ActiveDescendant ElementHandle? {
    get -> activeDescendant
    set {
      CheckMutable()
      activeDescendant = value
    }
  }

  internal func RawSlot(slot int32) []ElementHandle -> slots[slot]

  internal func Validate() {
    for i in 0 ... SlotCount { validateHandles(slots[i], SlotNames[i]) }
  }

  /// Initializes an empty relationship declaration.
  public init() {
    slots = [SlotCount][]ElementHandle
    for i in 0 ... SlotCount { slots[i] = AccessibilityEmpty.Handles }
  }
}

/// Defines accessibility data for a Blob without selecting a platform backend.
public class Accessibility {
  private var frozenOwner Type?
  private var declarationRole AccessibilityRole = AccessibilityRole.Auto
  private var declarationRange AccessibilityValue?
  private var declarationChecked AccessibilityChecked = AccessibilityChecked.Unspecified
  private var declarationSelected bool?
  private var declarationExpanded bool?
  private var declarationReadOnly bool?
  private var declarationRequired bool?
  private var declarationInvalid bool?
  private var declarationBusy bool?
  private var declarationLevel int32?
  private var declarationPositionInSet int32?
  private var declarationSizeOfSet int32?
  private var declarationRowIndex int32?
  private var declarationColumnIndex int32?
  private var declarationRowCount int32?
  private var declarationColumnCount int32?
  private var declarationOrientation AccessibilityOrientation = AccessibilityOrientation.Unspecified
  private var declarationModal bool?
  private var declarationMultiline bool?
  private var declarationMultiSelectable bool?
  private var declarationHasPopup bool?
  private var declarationLive AccessibilityLive = AccessibilityLive.Off
  private var declarationAtomic bool?
  private var declarationRelationships AccessibilityRelationships?
  private var declarationHidden bool
  private var declarationOnAction ((AccessibilityActionRequest) -> bool)?
  private var actions []AccessibilityAction = AccessibilityEmpty.Actions
  private var customRole string = ""
  private var name string = ""
  private var description string = ""
  private var value string = ""

  internal func Freeze(owner Type) {
    if frozenOwner != nil { return }
    frozenOwner = owner
    Range?.Freeze(owner)
    Relationships?.Freeze(owner)
  }

  private func CheckMutable() {
    if let owner = frozenOwner {
      throw InvalidOperationException(owner.Name + " modified after it was returned to Goo")
    }
  }

  private func setField[T](ref field T, value T) {
    CheckMutable()
    field = value
  }

  private func setText(ref field string, value string, name string) {
    CheckMutable()
    field = requireString(value, name)
  }

  /// Gets the role. Auto selects a neutral primitive default when one exists.
  public prop Role AccessibilityRole { get -> declarationRole set -> setField(&declarationRole, value) }
  /// Gets the platform-specific custom role name for AccessibilityRole.Custom.
  public prop CustomRole string { get -> customRole set -> setText(&customRole, value, "CustomRole") }
  /// Gets the accessible name.
  public prop Name string { get -> name set -> setText(&name, value, "Name") }
  /// Gets the accessible description.
  public prop Description string { get -> description set -> setText(&description, value, "Description") }
  /// Gets the string value.
  public prop Value string { get -> value set -> setText(&this.value, value, "Value") }
  /// Gets the optional numeric value metadata.
  public prop Range AccessibilityValue? { get -> declarationRange set -> setField(&declarationRange, value) }
  /// Gets the check state.
  public prop Checked AccessibilityChecked { get -> declarationChecked set -> setField(&declarationChecked, value) }
  /// Gets whether the item is selected when explicitly specified.
  public prop Selected bool? { get -> declarationSelected set -> setField(&declarationSelected, value) }
  /// Gets whether the item is expanded when explicitly specified.
  public prop Expanded bool? { get -> declarationExpanded set -> setField(&declarationExpanded, value) }
  /// Gets whether the item is read-only when explicitly specified.
  public prop ReadOnly bool? { get -> declarationReadOnly set -> setField(&declarationReadOnly, value) }
  /// Gets whether the item is required when explicitly specified.
  public prop Required bool? { get -> declarationRequired set -> setField(&declarationRequired, value) }
  /// Gets whether the item is invalid when explicitly specified.
  public prop Invalid bool? { get -> declarationInvalid set -> setField(&declarationInvalid, value) }
  /// Gets whether the item is busy when explicitly specified.
  public prop Busy bool? { get -> declarationBusy set -> setField(&declarationBusy, value) }
  /// Gets the one-based heading level when explicitly specified.
  public prop Level int32? { get -> declarationLevel set -> setField(&declarationLevel, value) }
  /// Gets the zero-based logical item position within its collection, including unrealized items.
  public prop PositionInSet int32? { get -> declarationPositionInSet set -> setField(&declarationPositionInSet, value) }
  /// Gets the logical item count for a collection or an item, including unrealized items.
  /// Desktop adapters use the collection count. Per-level item counts in a flat tree are not exposed.
  public prop SizeOfSet int32? { get -> declarationSizeOfSet set -> setField(&declarationSizeOfSet, value) }
  /// Gets the zero-based logical row index, including unrealized rows.
  /// Android exposes this value. The pinned AT-SPI, UIA and macOS adapters do not.
  public prop RowIndex int32? { get -> declarationRowIndex set -> setField(&declarationRowIndex, value) }
  /// Gets the zero-based logical column index, including unrealized columns.
  /// Android exposes this value. The pinned AT-SPI, UIA and macOS adapters do not.
  public prop ColumnIndex int32? { get -> declarationColumnIndex set -> setField(&declarationColumnIndex, value) }
  /// Gets the total logical row count, including unrealized rows.
  /// Android exposes this value. The pinned AT-SPI, UIA and macOS adapters do not.
  public prop RowCount int32? { get -> declarationRowCount set -> setField(&declarationRowCount, value) }
  /// Gets the total logical column count, including unrealized columns.
  /// Android exposes this value. The pinned AT-SPI, UIA and macOS adapters do not.
  public prop ColumnCount int32? { get -> declarationColumnCount set -> setField(&declarationColumnCount, value) }
  /// Gets the orientation when explicitly specified.
  public prop Orientation AccessibilityOrientation { get -> declarationOrientation set -> setField(&declarationOrientation, value) }
  /// Gets whether the item is modal when explicitly specified.
  public prop Modal bool? { get -> declarationModal set -> setField(&declarationModal, value) }
  /// Gets whether the item is multiline when explicitly specified.
  public prop Multiline bool? { get -> declarationMultiline set -> setField(&declarationMultiline, value) }
  /// Gets whether the item permits multiple selection when explicitly specified.
  public prop MultiSelectable bool? { get -> declarationMultiSelectable set -> setField(&declarationMultiSelectable, value) }
  /// Gets whether the item opens a popup when explicitly specified.
  public prop HasPopup bool? { get -> declarationHasPopup set -> setField(&declarationHasPopup, value) }
  /// Gets live-region announcement behavior.
  public prop Live AccessibilityLive { get -> declarationLive set -> setField(&declarationLive, value) }
  /// Gets whether a live-region update is atomic when explicitly specified.
  public prop Atomic bool? { get -> declarationAtomic set -> setField(&declarationAtomic, value) }
  /// Gets semantic relationships based on mounted ElementHandle identity.
  public prop Relationships AccessibilityRelationships? { get -> declarationRelationships set -> setField(&declarationRelationships, value) }
  /// Gets whether this element and its descendants are excluded from the semantic tree.
  public prop Hidden bool { get -> declarationHidden set -> setField(&declarationHidden, value) }
  /// Gets or sets actions advertised by a composed control.
  public prop Actions []AccessibilityAction {
    get -> copyValues(actions)
    set {
      CheckMutable()
      actions = cloneActions(value)
    }
  }
  /// Gets the handler for advertised composed-control actions.
  public prop OnAction((AccessibilityActionRequest) -> bool)? { get -> declarationOnAction set -> setField(&declarationOnAction, value) }

  internal prop RawActions []AccessibilityAction { get -> actions }

  /// Initializes a neutral semantic declaration.
  public init() { }

  internal func Validate() {
    validateRole(Role)
    validateChecked(Checked)
    validateOrientation(Orientation)
    validateLive(Live)
    if Role == AccessibilityRole.Custom && CustomRole == "" {
      throw ArgumentException("CustomRole is required for AccessibilityRole.Custom")
    }
    if let heading = Level && heading <= 0 { throw ArgumentOutOfRangeException("Level") }
    if let position = PositionInSet && position < 0 { throw ArgumentOutOfRangeException("PositionInSet") }
    if let size = SizeOfSet && size < 0 { throw ArgumentOutOfRangeException("SizeOfSet") }
    if let index = RowIndex && index < 0 { throw ArgumentOutOfRangeException("RowIndex") }
    if let index = ColumnIndex && index < 0 { throw ArgumentOutOfRangeException("ColumnIndex") }
    if let count = RowCount && count < 0 { throw ArgumentOutOfRangeException("RowCount") }
    if let count = ColumnCount && count < 0 { throw ArgumentOutOfRangeException("ColumnCount") }
    Range?.Validate()
    Relationships?.Validate()
    if actions.Length != 0 && OnAction == nil {
      throw ArgumentException("OnAction is required when Actions is specified")
    }
    if actions.Length == 0 && OnAction != nil {
      throw ArgumentException("Actions is required when OnAction is specified")
    }
  }
}

/// Carries optional data for one accessibility action request.
public class AccessibilityActionRequest {
  private let action AccessibilityAction
  private let value string
  private let selectionStart int32
  private let selectionLength int32
  private let selectionCaret int32
  private let scrollX float64
  private let scrollY float64

  /// Gets the requested operation.
  public prop Action AccessibilityAction { get -> action }
  /// Gets text supplied for SetValue.
  public prop Value string { get -> value }
  /// Gets the UTF-16 selection start in the exposed semantic value supplied for SetSelection.
  public prop SelectionStart int32 { get -> selectionStart }
  /// Gets the UTF-16 selection length in the exposed semantic value supplied for SetSelection.
  public prop SelectionLength int32 { get -> selectionLength }
  /// Gets the active UTF-16 endpoint supplied for SetSelection.
  public prop SelectionCaret int32 { get -> selectionCaret }
  /// Gets the horizontal logical target supplied for Scroll.
  public prop ScrollX float64 { get -> scrollX }
  /// Gets the vertical logical target supplied for Scroll.
  public prop ScrollY float64 { get -> scrollY }

  private init(action AccessibilityAction, value string, selectionStart int32,
    selectionLength int32, selectionCaret int32, scrollX float64, scrollY float64) {
    this.action = action
    this.value = value
    this.selectionStart = selectionStart
    this.selectionLength = selectionLength
    this.selectionCaret = selectionCaret
    this.scrollX = scrollX
    this.scrollY = scrollY
  }

  /// Initializes an action request with neutral optional data.
  /// @param action The requested operation.
  public init(action AccessibilityAction) {
    this.action = validateNeutralAction(action)
    value = ""
  }

  shared {
    /// Creates a value-change request.
    /// @param value The text to apply.
    public func SetValue(value string) AccessibilityActionRequest ->
      AccessibilityActionRequest(AccessibilityAction.SetValue, requireString(value, "value"), 0, 0, 0, 0.0, 0.0)

    /// Creates a selection-change request.
    /// @param start The nonnegative UTF-16 start in the exposed semantic value.
    /// @param length The nonnegative UTF-16 length in the exposed semantic value.
    public func SetSelection(start int32, length int32) AccessibilityActionRequest ->
      SetSelection(start, length, start >= 0 && length >= 0 && start <= Int32.MaxValue - length ? start + length : -1)

    /// Creates a selection-change request with an explicit active endpoint.
    /// @param start The nonnegative UTF-16 start in the exposed semantic value.
    /// @param length The nonnegative UTF-16 length in the exposed semantic value.
    /// @param caret The active endpoint, equal to start or start plus length.
    public func SetSelection(start int32, length int32, caret int32) AccessibilityActionRequest {
      if start < 0 { throw ArgumentOutOfRangeException("start") }
      if length < 0 { throw ArgumentOutOfRangeException("length") }
      if start > Int32.MaxValue - length { throw ArgumentOutOfRangeException("length") }
      if caret != start && caret != start + length { throw ArgumentOutOfRangeException("caret") }
      return AccessibilityActionRequest(AccessibilityAction.SetSelection, "", start, length, caret, 0.0, 0.0)
    }

    /// Creates a scroll request.
    /// @param x The finite nonnegative horizontal logical target.
    /// @param y The finite nonnegative vertical logical target.
    public func Scroll(x float64, y float64) AccessibilityActionRequest ->
      AccessibilityActionRequest(AccessibilityAction.Scroll, "", 0, 0, 0, validateScroll(x, "x"), validateScroll(y, "y"))
  }
}

/// Receives retained semantic-tree updates from a Window.
public interface AccessibilityAdapter {
  /// Receives the current mutable retained semantic tree on the UI thread.
  /// @param tree The current retained semantic tree.
  func Update(tree AccessibilityTree);
}

/// Reports resolved relationship IDs for one retained semantic node.
public interface AccessibilityRelationshipIds {
  /// Gets labeling targets in declaration order.
  prop LabelledBy IReadOnlyList[AccessibilityId] { get; }
  /// Gets description targets in declaration order.
  prop DescribedBy IReadOnlyList[AccessibilityId] { get; }
  /// Gets controlled targets in declaration order.
  prop Controls IReadOnlyList[AccessibilityId] { get; }
  /// Gets owned targets in declaration order.
  prop Owns IReadOnlyList[AccessibilityId] { get; }
  /// Gets flow targets in declaration order.
  prop FlowTo IReadOnlyList[AccessibilityId] { get; }
  /// Gets error-message targets in declaration order.
  prop ErrorMessage IReadOnlyList[AccessibilityId] { get; }
  /// Gets the active descendant target, when published.
  prop ActiveDescendant AccessibilityId? { get; }
}

internal class RetainedAccessibilityRelationshipIds : AccessibilityRelationshipIds {
  private let slots [][]AccessibilityId
  private var activeDescendant AccessibilityId?

  public prop LabelledBy IReadOnlyList[AccessibilityId] { get -> slots[0] }
  public prop DescribedBy IReadOnlyList[AccessibilityId] { get -> slots[1] }
  public prop Controls IReadOnlyList[AccessibilityId] { get -> slots[2] }
  public prop Owns IReadOnlyList[AccessibilityId] { get -> slots[3] }
  public prop FlowTo IReadOnlyList[AccessibilityId] { get -> slots[4] }
  public prop ErrorMessage IReadOnlyList[AccessibilityId] { get -> slots[5] }
  public prop ActiveDescendant AccessibilityId? { get -> activeDescendant }

  internal init() {
    slots = [AccessibilityRelationships.SlotCount][]AccessibilityId
    for i in 0 ... AccessibilityRelationships.SlotCount { slots[i] = AccessibilityEmpty.Ids }
  }

  internal func Apply(nextSlots [][]AccessibilityId, activeDescendant AccessibilityId?) bool {
    var unchanged = sameOptionalId(this.activeDescendant, activeDescendant)
    if unchanged {
      for i in 0 ... AccessibilityRelationships.SlotCount {
        if !sameArray(slots[i], nextSlots[i]) {
          unchanged = false
          break
        }
      }
    }
    if unchanged { return false }
    for i in 0 ... AccessibilityRelationships.SlotCount { slots[i] = nextSlots[i] }
    this.activeDescendant = activeDescendant
    return true
  }

  internal func Matches(manager AccessibilityManager, declaration AccessibilityRelationships) bool {
    if !sameOptionalId(this.activeDescendant, manager.IdFor(declaration.ActiveDescendant)) { return false }
    for i in 0 ... AccessibilityRelationships.SlotCount {
      if !matches(manager, slots[i], declaration.RawSlot(i)) { return false }
    }
    return true
  }

  private func matches(manager AccessibilityManager, current []AccessibilityId, handles []ElementHandle) bool {
    var index int32
    for handle in handles {
      if let id = manager.IdFor(handle) {
        if index >= current.Length || current[index] != id { return false }
        index++
      }
    }
    return index == current.Length
  }
}

/// Represents one retained semantic node. Adapters may retain this mutable view.
public interface AccessibilityNode {
  /// Gets the stable public semantic identifier.
  prop Id AccessibilityId { get; }
  /// Gets the resolved role.
  prop Role AccessibilityRole { get; }
  /// Gets the custom role text when Role is Custom.
  prop CustomRole string { get; }
  /// Gets the resolved name.
  prop Name string { get; }
  /// Gets the resolved description.
  prop Description string { get; }
  /// Gets the resolved string value.
  prop Value string { get; }
  /// Gets the resolved localized value text.
  prop ValueText string { get; }
  /// Gets the resolved numeric value.
  prop ValueNow float64? { get; }
  /// Gets the resolved numeric minimum.
  prop ValueMinimum float64? { get; }
  /// Gets the resolved numeric maximum.
  prop ValueMaximum float64? { get; }
  /// Gets the resolved check state.
  prop Checked AccessibilityChecked { get; }
  /// Gets the resolved selected state.
  prop Selected bool? { get; }
  /// Gets the resolved expanded state.
  prop Expanded bool? { get; }
  /// Gets the inherited disabled state.
  prop Disabled bool { get; }
  /// Gets the resolved read-only state.
  prop ReadOnly bool? { get; }
  /// Gets the resolved required state.
  prop Required bool? { get; }
  /// Gets the resolved invalid state.
  prop Invalid bool? { get; }
  /// Gets the resolved busy state.
  prop Busy bool? { get; }
  /// Gets the resolved one-based heading level.
  prop Level int32? { get; }
  /// Gets the zero-based logical collection item position.
  prop PositionInSet int32? { get; }
  /// Gets the total logical item count for a collection or an item.
  /// Desktop adapters use the collection count. Per-level item counts in a flat tree are not exposed.
  prop SizeOfSet int32? { get; }
  /// Gets the zero-based logical row index.
  /// Android exposes this value. The pinned AT-SPI, UIA and macOS adapters do not.
  prop RowIndex int32? { get; }
  /// Gets the zero-based logical column index.
  /// Android exposes this value. The pinned AT-SPI, UIA and macOS adapters do not.
  prop ColumnIndex int32? { get; }
  /// Gets the total logical row count.
  /// Android exposes this value. The pinned AT-SPI, UIA and macOS adapters do not.
  prop RowCount int32? { get; }
  /// Gets the total logical column count.
  /// Android exposes this value. The pinned AT-SPI, UIA and macOS adapters do not.
  prop ColumnCount int32? { get; }
  /// Gets the resolved orientation.
  prop Orientation AccessibilityOrientation { get; }
  /// Gets the resolved modal state.
  prop Modal bool? { get; }
  /// Gets the resolved multiline state.
  prop Multiline bool? { get; }
  /// Gets the resolved multiselectable state.
  prop MultiSelectable bool? { get; }
  /// Gets the resolved popup state.
  prop HasPopup bool? { get; }
  /// Gets the resolved live-region behavior.
  prop Live AccessibilityLive { get; }
  /// Gets the resolved atomic live-region state.
  prop Atomic bool? { get; }
  /// Gets whether this node owns keyboard focus.
  prop Focused bool { get; }
  /// Gets the transformed border bounds in window logical coordinates.
  prop Bounds ElementRect { get; }
  /// Gets the conservatively clipped window logical bounds, or nil when outside the viewport.
  prop VisibleBounds ElementRect? { get; }
  /// Gets whether exposed text represents a protected password value.
  prop IsPassword bool { get; }
  /// Gets built-in scroll geometry, or nil when this node has no scroll container.
  prop ScrollInfo AccessibilityScrollInfo? { get; }
  /// Gets the immutable editor text snapshot, when this node is a text editor.
  prop TextSnapshot TextSnapshot? { get; }
  /// Gets the UTF-16 selection start in the exposed semantic value, when this node has editable text.
  prop SelectionStart int32? { get; }
  /// Gets the UTF-16 selection length in the exposed semantic value, when this node has editable text.
  prop SelectionLength int32? { get; }
  /// Gets the UTF-16 active caret offset in the exposed semantic value, when this node has editable text.
  prop Caret int32? { get; }
  /// Gets supported actions in deterministic order.
  prop Actions IReadOnlyList[AccessibilityAction] { get; }
  /// Gets published semantic children in deterministic source order.
  prop Children IReadOnlyList[AccessibilityNode] { get; }
  /// Gets resolved public-ID relationships.
  prop Relationships AccessibilityRelationshipIds { get; }
}

internal struct AccessibilityNodeData {
  internal var Role AccessibilityRole
  internal var CustomRole string
  internal var Name string
  internal var Description string
  internal var Value string
  internal var ValueText string
  internal var ValueNow float64?
  internal var ValueMinimum float64?
  internal var ValueMaximum float64?
  internal var Checked AccessibilityChecked
  internal var Selected bool?
  internal var Expanded bool?
  internal var Disabled bool
  internal var ReadOnly bool?
  internal var Required bool?
  internal var Invalid bool?
  internal var Busy bool?
  internal var Level int32?
  internal var PositionInSet int32?
  internal var SizeOfSet int32?
  internal var RowIndex int32?
  internal var ColumnIndex int32?
  internal var RowCount int32?
  internal var ColumnCount int32?
  internal var Orientation AccessibilityOrientation
  internal var Modal bool?
  internal var Multiline bool?
  internal var MultiSelectable bool?
  internal var HasPopup bool?
  internal var Live AccessibilityLive
  internal var Atomic bool?
  internal var Focused bool
  internal var Bounds ElementRect
  internal var VisibleBounds ElementRect?
  internal var IsPassword bool
  internal var ScrollInfo AccessibilityScrollInfo?
  internal var SelectionStart int32?
  internal var SelectionLength int32?
  internal var Caret int32?

  internal func Matches(ref other AccessibilityNodeData) bool ->
    Role == other.Role && CustomRole == other.CustomRole && Name == other.Name
      && Description == other.Description && Value == other.Value && ValueText == other.ValueText
      && ValueNow == other.ValueNow && ValueMinimum == other.ValueMinimum && ValueMaximum == other.ValueMaximum
      && SelectionStart == other.SelectionStart && SelectionLength == other.SelectionLength && Caret == other.Caret
      && Checked == other.Checked && Selected == other.Selected && Expanded == other.Expanded
      && Disabled == other.Disabled && ReadOnly == other.ReadOnly && Required == other.Required
      && Invalid == other.Invalid && Busy == other.Busy && Level == other.Level
      && PositionInSet == other.PositionInSet && SizeOfSet == other.SizeOfSet
      && RowIndex == other.RowIndex && ColumnIndex == other.ColumnIndex
      && RowCount == other.RowCount && ColumnCount == other.ColumnCount
      && Orientation == other.Orientation && Modal == other.Modal && Multiline == other.Multiline
      && MultiSelectable == other.MultiSelectable && HasPopup == other.HasPopup
      && Live == other.Live && Atomic == other.Atomic && Focused == other.Focused
      && IsPassword == other.IsPassword && sameAccessibilityRect(Bounds, other.Bounds)
      && sameOptionalRect(VisibleBounds, other.VisibleBounds)
      && sameOptionalScroll(ScrollInfo, other.ScrollInfo)
}

internal class RetainedAccessibilityNode : AccessibilityNode {
  internal var Revision int64
  internal var PublishedEpoch int64
  internal var CachedButtonName string = ""
  internal var CachedButtonNameHash uint64
  internal var CachedButtonNameGeneration uint64
  internal var HasCachedButtonName bool
  private let id AccessibilityId
  private var data AccessibilityNodeData
  private var textSnapshot TextSnapshot?
  private var actionMask int32
  private var actions List[AccessibilityAction]?
  private var children List[AccessibilityNode]?
  private var relationships RetainedAccessibilityRelationshipIds?

  public prop Id AccessibilityId { get -> id }
  public prop Role AccessibilityRole { get -> data.Role }
  public prop CustomRole string { get -> data.CustomRole }
  public prop Name string { get -> data.Name }
  public prop Description string { get -> data.Description }
  public prop Value string { get -> data.Value }
  public prop ValueText string { get -> data.ValueText }
  public prop ValueNow float64? { get -> data.ValueNow }
  public prop ValueMinimum float64? { get -> data.ValueMinimum }
  public prop ValueMaximum float64? { get -> data.ValueMaximum }
  public prop Checked AccessibilityChecked { get -> data.Checked }
  public prop Selected bool? { get -> data.Selected }
  public prop Expanded bool? { get -> data.Expanded }
  public prop Disabled bool { get -> data.Disabled }
  public prop ReadOnly bool? { get -> data.ReadOnly }
  public prop Required bool? { get -> data.Required }
  public prop Invalid bool? { get -> data.Invalid }
  public prop Busy bool? { get -> data.Busy }
  public prop Level int32? { get -> data.Level }
  public prop PositionInSet int32? { get -> data.PositionInSet }
  public prop SizeOfSet int32? { get -> data.SizeOfSet }
  public prop RowIndex int32? { get -> data.RowIndex }
  public prop ColumnIndex int32? { get -> data.ColumnIndex }
  public prop RowCount int32? { get -> data.RowCount }
  public prop ColumnCount int32? { get -> data.ColumnCount }
  public prop Orientation AccessibilityOrientation { get -> data.Orientation }
  public prop Modal bool? { get -> data.Modal }
  public prop Multiline bool? { get -> data.Multiline }
  public prop MultiSelectable bool? { get -> data.MultiSelectable }
  public prop HasPopup bool? { get -> data.HasPopup }
  public prop Live AccessibilityLive { get -> data.Live }
  public prop Atomic bool? { get -> data.Atomic }
  public prop Focused bool { get -> data.Focused }
  public prop Bounds ElementRect { get -> data.Bounds }
  public prop VisibleBounds ElementRect? { get -> data.VisibleBounds }
  public prop IsPassword bool { get -> data.IsPassword }
  public prop ScrollInfo AccessibilityScrollInfo? { get -> data.ScrollInfo }
  public prop TextSnapshot TextSnapshot? { get -> textSnapshot }
  public prop SelectionStart int32? { get -> data.SelectionStart }
  public prop SelectionLength int32? { get -> data.SelectionLength }
  public prop Caret int32? { get -> data.Caret }
  public prop Actions IReadOnlyList[AccessibilityAction] {
    get -> if let values = actions { values } else { AccessibilityEmpty.Actions }
  }
  public prop Children IReadOnlyList[AccessibilityNode] {
    get -> if let values = children { values } else { AccessibilityEmpty.Nodes }
  }
  public prop Relationships AccessibilityRelationshipIds {
    get -> if let value = relationships { value } else { AccessibilityEmpty.RelationshipIds }
  }

  internal init(id AccessibilityId) {
    this.id = id
    data = AccessibilityNodeData{ CustomRole: "", Name: "", Description: "", Value: "", ValueText: "" }
  }

  internal func Apply(ref next AccessibilityNodeData, textDocument TextDocument?, actionMask int32) bool {
    if data.Matches(ref next) && snapshotMatches(textDocument) && this.actionMask == actionMask {
      return false
    }
    Revision++
    data = next
    updateTextSnapshot(textDocument)
    setActions(actionMask)
    return true
  }

  private func updateTextSnapshot(document TextDocument?) {
    if document == nil {
      textSnapshot = nil
      return
    }
    if textSnapshot == nil || textSnapshot!!.Version != document.Version {
      textSnapshot = document.Snapshot()
    }
  }

  private func snapshotMatches(document TextDocument?) bool ->
    if document == nil { textSnapshot == nil }
    else { textSnapshot != nil && textSnapshot!!.Version == document.Version }

  internal func SetChildren(values List[AccessibilityNode]) bool {
    if sameAccessibilityNodes(children, values) { return false }
    Revision++
    if values.Count == 0 {
      children = nil
      return true
    }
    let list = children ?? List[AccessibilityNode]()
    children = list
    list.Clear()
    list.AddRange(values)
    return true
  }

  internal func ClearRelationships() bool {
    if relationships == nil { return false }
    relationships = nil
    Revision++
    return true
  }

  internal func ApplyRelationships(nextSlots [][]AccessibilityId, activeDescendant AccessibilityId?) bool {
    var empty = activeDescendant == nil
    if empty {
      for i in 0 ... AccessibilityRelationships.SlotCount {
        if nextSlots[i].Length != 0 {
          empty = false
          break
        }
      }
    }
    if empty { return ClearRelationships() }
    let target = relationships ?? RetainedAccessibilityRelationshipIds()
    relationships = target
    let changed = target.Apply(nextSlots, activeDescendant)
    if changed { Revision++ }
    return changed
  }

  internal func RelationshipsMatch(manager AccessibilityManager, declaration AccessibilityRelationships) bool {
    if let current = relationships { return current.Matches(manager, declaration) }
    if manager.IdFor(declaration.ActiveDescendant) != nil { return false }
    for i in 0 ... AccessibilityRelationships.SlotCount {
      if manager.HasResolved(declaration.RawSlot(i)) { return false }
    }
    return true
  }

  internal func Supports(action AccessibilityAction) bool -> (actionMask & actionBit(action)) != 0

  private func setActions(mask int32) {
    if actionMask == mask { return }
    actionMask = mask
    if mask == 0 {
      actions = nil
      return
    }
    let list = actions ?? List[AccessibilityAction]()
    actions = list
    list.Clear()
    for value in int32(AccessibilityAction.Focus) ... int32(AccessibilityAction.ScrollIntoView) + 1 {
      let action = AccessibilityAction(value)
      if (mask & actionBit(action)) != 0 { list.Add(action) }
    }
  }
}

/// Represents the retained semantic tree delivered to an AccessibilityAdapter.
public interface AccessibilityTree {
  /// Gets the published root, or nil when no visible semantic node exists.
  prop Root AccessibilityNode? { get; }
  /// Gets the monotonic version for retained-tree mutations.
  prop Version int64 { get; }
}

internal class RetainedAccessibilityTree : AccessibilityTree {
  private var root AccessibilityNode?
  private var version int64

  public prop Root AccessibilityNode? { get -> root }
  public prop Version int64 { get -> version }

  internal init() { }

  internal func SetRoot(root AccessibilityNode?) bool {
    if this.root == root { return false }
    this.root = root
    return true
  }

  internal func MarkChanged() { version++ }
}

internal class AccessibilityEmpty {
  shared {
    internal let Handles []ElementHandle = []ElementHandle{}
    internal let Actions []AccessibilityAction = []AccessibilityAction{}
    internal let Ids []AccessibilityId = []AccessibilityId{}
    internal let Nodes []AccessibilityNode = []AccessibilityNode{}
    internal let RelationshipIds RetainedAccessibilityRelationshipIds = RetainedAccessibilityRelationshipIds()
  }
}

private func cloneHandles(values []?ElementHandle, name string) []ElementHandle {
  guard let source = values else { throw ArgumentNullException(name) }
  let result = copyValues(source)
  for handle in result {
    if handle == nil { throw ArgumentNullException(name) }
  }
  return result
}

private func validateHandles(values []ElementHandle, name string) {
  for value in values {
    if value == nil { throw ArgumentNullException(name) }
  }
  requireUnique(values, name)
}

private func cloneActions(values []?AccessibilityAction) []AccessibilityAction {
  guard let source = values else { throw ArgumentNullException("Actions") }
  let result = copyValues(source)
  for action in result { validateAction(action) }
  requireUnique(result, "Actions")
  return result
}

private func copyValues[T](values []T) []T {
  let result = [values.Length]T
  Array.Copy(values, result, values.Length)
  return result
}

private func requireUnique[T](values []T, name string) {
  let comparer = EqualityComparer[T].Default
  for value in values {
    var count int32
    for candidate in values {
      if comparer.Equals(candidate, value) { count++ }
    }
    if count != 1 { throw ArgumentException(name + " cannot contain duplicates") }
  }
}

private func validateAction(value AccessibilityAction) AccessibilityAction {
  if int32(value) < int32(AccessibilityAction.Focus) || int32(value) > int32(AccessibilityAction.ScrollIntoView) {
    throw ArgumentOutOfRangeException("Action")
  }
  return value
}

private func validateNeutralAction(value AccessibilityAction) AccessibilityAction {
  validateAction(value)
  if value == AccessibilityAction.SetValue || value == AccessibilityAction.SetSelection
    || value == AccessibilityAction.Scroll {
    throw ArgumentException("Use the matching AccessibilityActionRequest factory")
  }
  return value
}

private func validateOptionalNumber(value float64?, name string) float64? {
  if let number = value && (Double.IsNaN(number) || Double.IsInfinity(number)) {
    throw ArgumentOutOfRangeException(name)
  }
  return value
}

private func requireString(value string, name string) string {
  if value == nil { throw ArgumentNullException(name) }
  return value
}

private func validateScroll(value float64, name string) float64 {
  if Double.IsNaN(value) || Double.IsInfinity(value) || value < 0.0 {
    throw ArgumentOutOfRangeException(name)
  }
  return value
}

private func validateRole(value AccessibilityRole) {
  if int32(value) < int32(AccessibilityRole.Auto) || int32(value) > int32(AccessibilityRole.Tooltip) {
    throw ArgumentOutOfRangeException("Role")
  }
}

private func validateChecked(value AccessibilityChecked) {
  if int32(value) < int32(AccessibilityChecked.Unspecified) || int32(value) > int32(AccessibilityChecked.Mixed) {
    throw ArgumentOutOfRangeException("Checked")
  }
}

private func validateOrientation(value AccessibilityOrientation) {
  if int32(value) < int32(AccessibilityOrientation.Unspecified) || int32(value) > int32(AccessibilityOrientation.Vertical) {
    throw ArgumentOutOfRangeException("Orientation")
  }
}

private func validateLive(value AccessibilityLive) {
  if int32(value) < int32(AccessibilityLive.Off) || int32(value) > int32(AccessibilityLive.Assertive) {
    throw ArgumentOutOfRangeException("Live")
  }
}

internal func actionBit(action AccessibilityAction) int32 -> int32(1) << int32(action)

internal func sameArray[T](left []T, right []T) bool {
  if left.Length != right.Length { return false }
  let comparer = EqualityComparer[T].Default
  for i in 0 ... left.Length {
    if !comparer.Equals(left[i], right[i]) { return false }
  }
  return true
}

private func sameOptionalId(left AccessibilityId?, right AccessibilityId?) bool ->
  if let l = left, let r = right { l.Value == r.Value } else { left == nil && right == nil }

private func sameAccessibilityRect(left ElementRect, right ElementRect) bool ->
  left.X == right.X && left.Y == right.Y && left.Width == right.Width && left.Height == right.Height

private func sameOptionalRect(left ElementRect?, right ElementRect?) bool ->
  if let l = left, let r = right { sameAccessibilityRect(l, r) } else { left == nil && right == nil }

private func sameOptionalScroll(left AccessibilityScrollInfo?, right AccessibilityScrollInfo?) bool ->
  if let l = left, let r = right {
    l.X == r.X && l.Y == r.Y && l.TargetX == r.TargetX && l.TargetY == r.TargetY
      && l.MaximumX == r.MaximumX && l.MaximumY == r.MaximumY
      && l.ViewportWidth == r.ViewportWidth && l.ViewportHeight == r.ViewportHeight
  } else { left == nil && right == nil }

private func sameAccessibilityNodes(left List[AccessibilityNode]?, right List[AccessibilityNode]) bool {
  if left == nil { return right.Count == 0 }
  if left.Count != right.Count { return false }
  for i in 0 ... right.Count {
    if left[i] != right[i] { return false }
  }
  return true
}
