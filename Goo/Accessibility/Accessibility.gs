package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import System.Threading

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
public struct AccessibilityId : IEquatable[AccessibilityId] {
    /// Gets or initializes the stable semantic node identifier.
    public prop Value int64 { get; init }
    /// Initializes a semantic node identifier.
    public init(value int64) { Value = value }
    /// Reports whether this identifier equals another.
    public func Equals(other AccessibilityId) bool -> Value == other.Value
    /// Reports whether this identifier equals another object.
    public override func Equals(obj object?) bool -> obj is AccessibilityId o && Value == o.Value
    /// Returns a hash code consistent with value equality.
    public override func GetHashCode() int32 -> Value.GetHashCode()
}

/// Reports whether two accessibility identifiers are equal.
public func (left AccessibilityId) operator == (right AccessibilityId) bool -> left.Equals(right)
/// Reports whether two accessibility identifiers differ.
public func (left AccessibilityId) operator != (right AccessibilityId) bool -> !left.Equals(right)

/// Reports logical scroll offsets, targets, limits, and viewport dimensions.
public struct AccessibilityScrollInfo : IEquatable[AccessibilityScrollInfo] {
    /// Gets the current horizontal offset.
    public prop X float64 { get; init }
    /// Gets the current vertical offset.
    public prop Y float64 { get; init }
    /// Gets the horizontal animation target.
    public prop TargetX float64 { get; init }
    /// Gets the vertical animation target.
    public prop TargetY float64 { get; init }
    /// Gets the maximum horizontal offset.
    public prop MaximumX float64 { get; init }
    /// Gets the maximum vertical offset.
    public prop MaximumY float64 { get; init }
    /// Gets the untransformed viewport width.
    public prop ViewportWidth float64 { get; init }
    /// Gets the untransformed viewport height.
    public prop ViewportHeight float64 { get; init }

    /// Reports whether this scroll info equals another.
    public func Equals(other AccessibilityScrollInfo) bool ->
        X.Equals(other.X) && Y.Equals(other.Y) && TargetX.Equals(other.TargetX)
        && TargetY.Equals(other.TargetY) && MaximumX.Equals(other.MaximumX)
        && MaximumY.Equals(other.MaximumY) && ViewportWidth.Equals(other.ViewportWidth)
        && ViewportHeight.Equals(other.ViewportHeight)
    /// Reports whether this scroll info equals another object.
    public override func Equals(obj object?) bool -> obj is AccessibilityScrollInfo o && Equals(o)
    /// Returns a hash code consistent with value equality.
    public override func GetHashCode() int32 ->
        HashCode.Combine(X, Y, TargetX, TargetY, MaximumX, MaximumY, ViewportWidth, ViewportHeight)
}

/// Reports whether two accessibility scroll infos are equal.
public func (left AccessibilityScrollInfo) operator == (
    right AccessibilityScrollInfo) bool -> left.Equals(right)
/// Reports whether two accessibility scroll infos differ.
public func (left AccessibilityScrollInfo) operator != (
    right AccessibilityScrollInfo) bool -> !left.Equals(right)

/// Describes one range value exposed by a semantic widget.
public struct AccessibilityValue : IEquatable[AccessibilityValue] {
    private var now float64?
    private var minimum float64?
    private var maximum float64?
    private var text string?

    /// Gets the current numeric value, when one exists.
    public prop Now float64? { get -> now init -> now = optNum(value, "Now") }
    /// Gets the minimum numeric value, when one exists.
    public prop Minimum float64? { get -> minimum init -> minimum = optNum(value, "Minimum") }
    /// Gets the maximum numeric value, when one exists.
    public prop Maximum float64? { get -> maximum init -> maximum = optNum(value, "Maximum") }
    /// Gets the localized value text, when one exists.
    public prop Text string { get -> text ?? "" init -> text = reqStr(value, "Text") }

    /// Initializes a range value with optional bounds and text.
    public init(now float64? = nil, minimum float64? = nil, maximum float64? = nil, text string = "") {
        this.now = optNum(now, "now")
        this.minimum = optNum(minimum, "minimum")
        this.maximum = optNum(maximum, "maximum")
        this.text = reqStr(text, "text")
    }

    /// Reports whether this range value equals another.
    public func Equals(other AccessibilityValue) bool ->
        now == other.now && minimum == other.minimum && maximum == other.maximum
        && String.Equals(Text, other.Text, StringComparison.Ordinal)
    /// Reports whether this range value equals another object.
    public override func Equals(obj object?) bool -> obj is AccessibilityValue o && Equals(o)
    /// Returns a hash code consistent with value equality.
    public override func GetHashCode() int32 -> HashCode.Combine(now, minimum, maximum, Text)

    internal func Validate() {
        if let lo = minimum, let hi = maximum && lo > hi { throw ArgumentException("Minimum > Maximum") }
        if let cur = now {
            if let lo = minimum && cur < lo { throw ArgumentException("Now is below Minimum") }
            if let hi = maximum && cur > hi { throw ArgumentException("Now is above Maximum") }
        }
    }
}

/// Reports whether two accessibility values are equal.
public func (left AccessibilityValue) operator == (right AccessibilityValue) bool -> left.Equals(right)
/// Reports whether two accessibility values differ.
public func (left AccessibilityValue) operator != (right AccessibilityValue) bool -> !left.Equals(right)

/// Defines stable mounted-element relationships for one semantic declaration.
public class AccessibilityRelationships {
    shared {
        internal const SlotCount int32 = 6
        private let names []string = []string{
            "LabelledBy", "DescribedBy", "Controls", "Owns", "FlowTo", "ErrorMessage",
        }
    }

    private var frozen Type?
    private let slots [][]ElementHandle = makeSlots(AccessibilityMetadata.EmptyHandles)
    private var active ElementHandle?

    internal func Freeze(owner Type) { frozen ??= owner }

    private func setSlot(i int32, value IReadOnlyList[ElementHandle]?) {
        checkFrozen(frozen)
        slots[i] = cloneHandles(value, names[i])
    }

    /// Gets or sets the elements that label this element.
    public prop LabelledBy IReadOnlyList[ElementHandle] { get -> copyArr(slots[0]) set -> setSlot(0, value) }
    /// Gets or sets the elements that describe this element.
    public prop DescribedBy IReadOnlyList[ElementHandle] { get -> copyArr(slots[1]) set -> setSlot(1, value) }
    /// Gets or sets the elements controlled by this element.
    public prop Controls IReadOnlyList[ElementHandle] { get -> copyArr(slots[2]) set -> setSlot(2, value) }
    /// Gets or sets the elements owned by this element.
    public prop Owns IReadOnlyList[ElementHandle] { get -> copyArr(slots[3]) set -> setSlot(3, value) }
    /// Gets or sets the next logical reading targets for this element.
    public prop FlowTo IReadOnlyList[ElementHandle] { get -> copyArr(slots[4]) set -> setSlot(4, value) }
    /// Gets or sets the elements that describe a current error.
    public prop ErrorMessage IReadOnlyList[ElementHandle] { get -> copyArr(slots[5]) set -> setSlot(5, value) }
    /// Gets or sets the active descendant, when one is mounted.
    public prop ActiveDescendant ElementHandle? {
        get -> active
        set {
            checkFrozen(frozen)
            active = value
        }
    }

    internal func RawSlot(i int32) []ElementHandle -> slots[i]
    internal func SetRawSlot(i int32, v []ElementHandle) { slots[i] = v }

    internal func Validate() {
        for i in 0 ... SlotCount {
            for v in slots[i] { if v == nil { throw ArgumentNullException(names[i]) } }
            reqUnique(slots[i], names[i])
        }
    }

    /// Initializes an empty relationship declaration.
    public init() { }
}

internal data struct CoreSubA11yCore {
    internal var Role AccessibilityRole
    internal var CustomRole string
    internal var Name string
    internal var Description string
    internal var Value string
    internal var Range AccessibilityValue?
    internal var Checked AccessibilityChecked
    internal var Selected bool?
    internal var Expanded bool?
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

    shared {
        internal let Empty CoreSubA11yCore = CoreSubA11yCore{
            CustomRole: "", Name: "", Description: "", Value: "" }
    }
}

/// Defines accessibility data for a Blob without selecting a platform backend.
public class Accessibility {
    private var frozen Type?
    internal var D CoreSubA11yCore = CoreSubA11yCore.Empty
    private var rels AccessibilityRelationships?
    private var hidden bool
    private var onAction((AccessibilityActionRequest) -> bool)?
    private var actions []AccessibilityAction = AccessibilityMetadata.EmptyActions

    internal func Freeze(owner Type) {
        if frozen != nil { return }
        frozen = owner
        rels?.Freeze(owner)
    }

    private func setF[T](ref field T, value T) {
        checkFrozen(frozen)
        field = value
    }

    private func setT(ref field string, value string, name string) { setF(&field, reqStr(value, name)) }

    /// Gets the role. Auto selects a neutral primitive default when one exists.
    public prop Role AccessibilityRole { get -> D.Role set -> setF(&D.Role, value) }
    /// Gets the platform-specific custom role name for AccessibilityRole.Custom.
    public prop CustomRole string { get -> D.CustomRole set -> setT(&D.CustomRole, value, "CustomRole") }
    /// Gets the accessible name.
    public prop Name string { get -> D.Name set -> setT(&D.Name, value, "Name") }
    /// Gets the accessible description.
    public prop Description string { get -> D.Description set -> setT(&D.Description, value, "Description") }
    /// Gets the string value.
    public prop Value string { get -> D.Value set -> setT(&D.Value, value, "Value") }
    /// Gets the optional numeric value metadata.
    public prop Range AccessibilityValue? { get -> D.Range set -> setF(&D.Range, value) }
    /// Gets the check state.
    public prop Checked AccessibilityChecked { get -> D.Checked set -> setF(&D.Checked, value) }
    /// Gets whether the item is selected when explicitly specified.
    public prop Selected bool? { get -> D.Selected set -> setF(&D.Selected, value) }
    /// Gets whether the item is expanded when explicitly specified.
    public prop Expanded bool? { get -> D.Expanded set -> setF(&D.Expanded, value) }
    /// Gets whether the item is read-only when explicitly specified.
    public prop ReadOnly bool? { get -> D.ReadOnly set -> setF(&D.ReadOnly, value) }
    /// Gets whether the item is required when explicitly specified.
    public prop Required bool? { get -> D.Required set -> setF(&D.Required, value) }
    /// Gets whether the item is invalid when explicitly specified.
    public prop Invalid bool? { get -> D.Invalid set -> setF(&D.Invalid, value) }
    /// Gets whether the item is busy when explicitly specified.
    public prop Busy bool? { get -> D.Busy set -> setF(&D.Busy, value) }
    /// Gets the one-based heading level when explicitly specified.
    public prop Level int32? { get -> D.Level set -> setF(&D.Level, value) }
    /// Gets the zero-based logical item position within its collection, including unrealized items.
    public prop PositionInSet int32? { get -> D.PositionInSet set -> setF(&D.PositionInSet, value) }
    /// Gets the logical item count for a collection or an item, including unrealized items.
    /// Desktop adapters use the collection count. Per-level item counts in a flat tree are not exposed.
    public prop SizeOfSet int32? { get -> D.SizeOfSet set -> setF(&D.SizeOfSet, value) }
    /// Gets the zero-based logical row index, including unrealized rows.
    /// Android exposes this value. The pinned AT-SPI, UIA and macOS adapters do not.
    public prop RowIndex int32? { get -> D.RowIndex set -> setF(&D.RowIndex, value) }
    /// Gets the zero-based logical column index, including unrealized columns.
    /// Android exposes this value. The pinned AT-SPI, UIA and macOS adapters do not.
    public prop ColumnIndex int32? { get -> D.ColumnIndex set -> setF(&D.ColumnIndex, value) }
    /// Gets the total logical row count, including unrealized rows.
    /// Android exposes this value. The pinned AT-SPI, UIA and macOS adapters do not.
    public prop RowCount int32? { get -> D.RowCount set -> setF(&D.RowCount, value) }
    /// Gets the total logical column count, including unrealized columns.
    /// Android exposes this value. The pinned AT-SPI, UIA and macOS adapters do not.
    public prop ColumnCount int32? { get -> D.ColumnCount set -> setF(&D.ColumnCount, value) }
    /// Gets the orientation when explicitly specified.
    public prop Orientation AccessibilityOrientation {
        get -> D.Orientation
        set -> setF(&D.Orientation, value)
    }
    /// Gets whether the item is modal when explicitly specified.
    public prop Modal bool? { get -> D.Modal set -> setF(&D.Modal, value) }
    /// Gets whether the item is multiline when explicitly specified.
    public prop Multiline bool? { get -> D.Multiline set -> setF(&D.Multiline, value) }
    /// Gets whether the item permits multiple selection when explicitly specified.
    public prop MultiSelectable bool? { get -> D.MultiSelectable set -> setF(&D.MultiSelectable, value) }
    /// Gets whether the item opens a popup when explicitly specified.
    public prop HasPopup bool? { get -> D.HasPopup set -> setF(&D.HasPopup, value) }
    /// Gets live-region announcement behavior.
    public prop Live AccessibilityLive { get -> D.Live set -> setF(&D.Live, value) }
    /// Gets whether a live-region update is atomic when explicitly specified.
    public prop Atomic bool? { get -> D.Atomic set -> setF(&D.Atomic, value) }
    /// Gets semantic relationships based on mounted ElementHandle identity.
    public prop Relationships AccessibilityRelationships? {
        get -> rels
        set -> setF(&rels, value)
    }
    /// Gets whether this element and its descendants are excluded from the semantic tree.
    public prop Hidden bool { get -> hidden set -> setF(&hidden, value) }
    /// Gets or sets actions advertised by a composed control.
    public prop Actions IReadOnlyList[AccessibilityAction] {
        get -> copyArr(actions)
        set -> setF(&actions, cloneActions(value))
    }
    /// Gets the handler for advertised composed-control actions.
    public prop OnAction((AccessibilityActionRequest) -> bool)? {
        get -> onAction
        set -> setF(&onAction, value)
    }

    internal prop RawActions []AccessibilityAction { get -> actions }

    /// Initializes a neutral semantic declaration.
    public init() { }

    internal func CloneWithName(nextName string) Accessibility {
        let copy = Accessibility{...this}
        copy.D.Name = reqStr(nextName, "AccessibilityName")
        return copy
    }

    internal func CloneWithRole(nextRole AccessibilityRole) Accessibility {
        let copy = Accessibility{...this}
        copy.D.Role = nextRole
        return copy
    }

    shared {
        /// Attaches accessibility relationships or required/invalid state onto a target element within content.
        public func Attach(content Blob, target ElementHandle? = nil,
            relationships AccessibilityRelationships? = nil,
            required bool? = nil, invalid bool? = nil) Blob {
            ArgumentNullException.ThrowIfNull(content)
            return CoreSubA11yAttachEl(CoreSubA11yAttach(content, target, relationships, required, invalid))
        }
    }

    internal func Validate() {
        checkEnum(int32(Role), int32(AccessibilityRole.Tooltip), "Role")
        checkEnum(int32(Checked), int32(AccessibilityChecked.Mixed), "Checked")
        checkEnum(int32(Orientation), int32(AccessibilityOrientation.Vertical), "Orientation")
        checkEnum(int32(Live), int32(AccessibilityLive.Assertive), "Live")
        if Role == AccessibilityRole.Custom && CustomRole == "" {
            throw ArgumentException("CustomRole is required for AccessibilityRole.Custom")
        }
        reqMin(Level, 1, "Level")
        reqMin(PositionInSet, 0, "PositionInSet")
        reqMin(SizeOfSet, 0, "SizeOfSet")
        reqMin(RowIndex, 0, "RowIndex")
        reqMin(ColumnIndex, 0, "ColumnIndex")
        reqMin(RowCount, 0, "RowCount")
        reqMin(ColumnCount, 0, "ColumnCount")
        Range?.Validate()
        Relationships?.Validate()
        if (actions.Length != 0) != (OnAction != nil) {
            throw ArgumentException(actions.Length != 0 ? "OnAction required" : "Actions required")
        }
    }
}

/// Carries optional data for one accessibility action request.
public struct AccessibilityActionRequest : IEquatable[AccessibilityActionRequest] {
    private let value string?

    /// Gets the requested operation.
    public prop Action AccessibilityAction { get; }
    /// Gets text supplied for SetValue.
    public prop Value string { get -> value ?? "" }
    /// Gets the UTF-16 selection start in the exposed semantic value supplied for SetSelection.
    public prop SelectionStart int32 { get; }
    /// Gets the UTF-16 selection length in the exposed semantic value supplied for SetSelection.
    public prop SelectionLength int32 { get; }
    /// Gets the active UTF-16 endpoint supplied for SetSelection.
    public prop SelectionCaret int32 { get; }
    /// Gets the horizontal logical target supplied for Scroll.
    public prop ScrollX float64 { get; }
    /// Gets the vertical logical target supplied for Scroll.
    public prop ScrollY float64 { get; }

    private init(action AccessibilityAction, value string, start int32, len int32, caret int32,
        sx float64, sy float64) {
        Action = action
        this.value = value
        SelectionStart = start
        SelectionLength = len
        SelectionCaret = caret
        ScrollX = sx
        ScrollY = sy
    }

    /// Initializes an action request with neutral optional data.
    /// @param action The requested operation.
    public init(action AccessibilityAction) {
        checkEnum(int32(action), int32(AccessibilityAction.ScrollIntoView), "Action")
        if action == AccessibilityAction.SetValue || action == AccessibilityAction.SetSelection
            || action == AccessibilityAction.Scroll {
            throw ArgumentException("Use the matching AccessibilityActionRequest factory")
        }
        Action = action
        value = ""
    }

    shared {
        /// Creates a value-change request.
        /// @param value The text to apply.
        public func SetValue(value string) AccessibilityActionRequest ->
            AccessibilityActionRequest(AccessibilityAction.SetValue, reqStr(value, "value"),
                0, 0, 0, 0.0, 0.0)

        /// Creates a selection-change request.
        /// @param start The nonnegative UTF-16 start in the exposed semantic value.
        /// @param length The nonnegative UTF-16 length in the exposed semantic value.
        public func SetSelection(start int32, length int32) AccessibilityActionRequest ->
            SetSelection(start, length,
                start >= 0 && length >= 0 && start <= Int32.MaxValue - length ? start + length : -1)

        /// Creates a selection-change request with an explicit active endpoint.
        /// @param start The nonnegative UTF-16 start in the exposed semantic value.
        /// @param length The nonnegative UTF-16 length in the exposed semantic value.
        /// @param caret The active endpoint, equal to start or start plus length.
        public func SetSelection(start int32, length int32, caret int32) AccessibilityActionRequest {
            if start < 0 { throw ArgumentOutOfRangeException("start") }
            if length < 0 || start > Int32.MaxValue - length { throw ArgumentOutOfRangeException("length") }
            if caret != start && caret != start + length { throw ArgumentOutOfRangeException("caret") }
            return AccessibilityActionRequest(AccessibilityAction.SetSelection, "",
                start, length, caret, 0.0, 0.0)
        }

        /// Creates a scroll request.
        /// @param x The finite nonnegative horizontal logical target.
        /// @param y The finite nonnegative vertical logical target.
        public func Scroll(x float64, y float64) AccessibilityActionRequest ->
            AccessibilityActionRequest(AccessibilityAction.Scroll, "", 0, 0, 0,
                checkScroll(x, "x"), checkScroll(y, "y"))
    }

    /// Reports whether this action request equals another.
    public func Equals(other AccessibilityActionRequest) bool ->
        Action == other.Action && String.Equals(Value, other.Value, StringComparison.Ordinal)
        && SelectionStart == other.SelectionStart && SelectionLength == other.SelectionLength
        && SelectionCaret == other.SelectionCaret
        && ScrollX.Equals(other.ScrollX) && ScrollY.Equals(other.ScrollY)
    /// Reports whether this action request equals another object.
    public override func Equals(obj object?) bool -> obj is AccessibilityActionRequest o && Equals(o)
    /// Returns a hash code consistent with value equality.
    public override func GetHashCode() int32 ->
        HashCode.Combine(int32(Action), Value, SelectionStart, SelectionLength,
            SelectionCaret, ScrollX, ScrollY)
}

/// Reports whether two accessibility action requests are equal.
public func (left AccessibilityActionRequest) operator == (
    right AccessibilityActionRequest) bool -> left.Equals(right)
/// Reports whether two accessibility action requests differ.
public func (left AccessibilityActionRequest) operator != (
    right AccessibilityActionRequest) bool -> !left.Equals(right)

internal class CoreSubA11yRelIds : AccessibilityRelationshipIds {
    private let slots [][]AccessibilityId = makeSlots(AccessibilityMetadata.EmptyIds)
    private var active AccessibilityId?

    public prop LabelledBy IReadOnlyList[AccessibilityId] { get -> slots[0] }
    public prop DescribedBy IReadOnlyList[AccessibilityId] { get -> slots[1] }
    public prop Controls IReadOnlyList[AccessibilityId] { get -> slots[2] }
    public prop Owns IReadOnlyList[AccessibilityId] { get -> slots[3] }
    public prop FlowTo IReadOnlyList[AccessibilityId] { get -> slots[4] }
    public prop ErrorMessage IReadOnlyList[AccessibilityId] { get -> slots[5] }
    public prop ActiveDescendant AccessibilityId? { get -> active }

    internal func Apply(nextSlots [][]AccessibilityId, nextActive AccessibilityId?) bool {
        var same = active == nextActive
        for i in 0 ... 6 { if same && !sameArray(slots[i], nextSlots[i]) { same = false } }
        if same { return false }
        for i in 0 ... 6 { slots[i] = nextSlots[i] }
        active = nextActive
        return true
    }

    internal func Matches(mgr AccessibilityManager, decl AccessibilityRelationships) bool {
        if active != mgr.IdFor(decl.ActiveDescendant) { return false }
        for i in 0 ... 6 {
            let cur = slots[i]
            var idx int32
            for h in decl.RawSlot(i) {
                if let id = mgr.IdFor(h) {
                    if idx >= cur.Length || cur[idx] != id { return false }
                    idx++
                }
            }
            if idx != cur.Length { return false }
        }
        return true
    }
}

internal data struct CoreSubA11yData {
    internal var D CoreSubA11yCore
    internal var Disabled bool
    internal var Focused bool
    internal var Bounds ElementRect
    internal var VisibleBounds ElementRect?
    internal var IsPassword bool
    internal var ScrollInfo AccessibilityScrollInfo?
    internal var SelectionStart int32?
    internal var SelectionLength int32?
    internal var Caret int32?
}

internal class RetainedAccessibilityNode : AccessibilityNode {
    internal var Revision int64
    internal var PublishedEpoch int64
    internal var CachedButtonName string = ""
    internal var CachedButtonNameHash uint64
    internal var CachedButtonNameGeneration uint64
    internal var HasCachedButtonName bool
    private let id AccessibilityId
    private var data CoreSubA11yData = CoreSubA11yData{ D: CoreSubA11yCore.Empty }
    private var textSnapshot TextSnapshot?
    private var actionMask int32
    private var actions List[AccessibilityAction]?
    private var children List[AccessibilityNode]?
    private var rels CoreSubA11yRelIds?

    public prop Id AccessibilityId { get -> id }
    public prop Role AccessibilityRole { get -> data.D.Role }
    public prop CustomRole string { get -> data.D.CustomRole }
    public prop Name string { get -> data.D.Name }
    public prop Description string { get -> data.D.Description }
    public prop Value string { get -> data.D.Value }
    public prop ValueText string { get -> data.D.Range?.Text ?? "" }
    public prop ValueNow float64? { get -> data.D.Range?.Now }
    public prop ValueMinimum float64? { get -> data.D.Range?.Minimum }
    public prop ValueMaximum float64? { get -> data.D.Range?.Maximum }
    public prop Checked AccessibilityChecked { get -> data.D.Checked }
    public prop Selected bool? { get -> data.D.Selected }
    public prop Expanded bool? { get -> data.D.Expanded }
    public prop Disabled bool { get -> data.Disabled }
    public prop ReadOnly bool? { get -> data.D.ReadOnly }
    public prop Required bool? { get -> data.D.Required }
    public prop Invalid bool? { get -> data.D.Invalid }
    public prop Busy bool? { get -> data.D.Busy }
    public prop Level int32? { get -> data.D.Level }
    public prop PositionInSet int32? { get -> data.D.PositionInSet }
    public prop SizeOfSet int32? { get -> data.D.SizeOfSet }
    public prop RowIndex int32? { get -> data.D.RowIndex }
    public prop ColumnIndex int32? { get -> data.D.ColumnIndex }
    public prop RowCount int32? { get -> data.D.RowCount }
    public prop ColumnCount int32? { get -> data.D.ColumnCount }
    public prop Orientation AccessibilityOrientation { get -> data.D.Orientation }
    public prop Modal bool? { get -> data.D.Modal }
    public prop Multiline bool? { get -> data.D.Multiline }
    public prop MultiSelectable bool? { get -> data.D.MultiSelectable }
    public prop HasPopup bool? { get -> data.D.HasPopup }
    public prop Live AccessibilityLive { get -> data.D.Live }
    public prop Atomic bool? { get -> data.D.Atomic }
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
        get -> if let v = actions { v } else { AccessibilityMetadata.EmptyActions }
    }
    public prop Children IReadOnlyList[AccessibilityNode] {
        get -> if let v = children { v } else { AccessibilityMetadata.EmptyNodes }
    }
    public prop Relationships AccessibilityRelationshipIds { get -> rels ?? AccessibilityMetadata.EmptyRels }

    internal init(id AccessibilityId) { this.id = id }

    internal func Apply(ref next CoreSubA11yData, doc TextDocument?, mask int32) bool {
        let sameDoc = doc == nil ? textSnapshot == nil : textSnapshot?.Version == doc.Version
        if data.Equals(next) && sameDoc && actionMask == mask { return false }
        Revision++
        data = next
        if doc == nil { textSnapshot = nil } else if !sameDoc { textSnapshot = doc.Snapshot() }
        if actionMask != mask {
            actionMask = mask
            if mask == 0 { actions = nil } else {
                let list = actions ??= List[AccessibilityAction]()
                list.Clear()
                for v in 0 ... int32(AccessibilityAction.ScrollIntoView) + 1 {
                    if (mask & (1 << v)) != 0 { list.Add(AccessibilityAction(v)) }
                }
            }
        }
        return true
    }

    internal func SetChildren(values List[AccessibilityNode]) bool {
        if sameNodes(children, values) { return false }
        Revision++
        if values.Count == 0 {
            children = nil
            return true
        }
        let list = children ??= List[AccessibilityNode]()
        list.Clear()
        list.AddRange(values)
        return true
    }

    internal func ClearRelationships() bool {
        if rels == nil { return false }
        rels = nil
        Revision++
        return true
    }

    internal func ApplyRelationships(nextSlots [][]AccessibilityId, active AccessibilityId?) bool {
        var empty = active == nil
        for i in 0 ... 6 { if nextSlots[i].Length != 0 { empty = false } }
        if empty { return ClearRelationships() }
        let changed = (rels ??= CoreSubA11yRelIds()).Apply(nextSlots, active)
        if changed { Revision++ }
        return changed
    }

    internal func RelationshipsMatch(mgr AccessibilityManager, decl AccessibilityRelationships) bool {
        if let cur = rels { return cur.Matches(mgr, decl) }
        if mgr.IdFor(decl.ActiveDescendant) != nil { return false }
        for i in 0 ... 6 { if mgr.HasResolved(decl.RawSlot(i)) { return false } }
        return true
    }

    internal func Supports(action AccessibilityAction) bool -> (actionMask & (1 << int32(action))) != 0
}

internal class CoreSubA11yTree : AccessibilityTree {
    private var root AccessibilityNode?
    private var version int64
    public prop Root AccessibilityNode? { get -> root }
    public prop Version int64 { get -> version }
    internal func SetRoot(root AccessibilityNode?) bool {
        if this.root == root { return false }
        this.root = root
        return true
    }
    internal func MarkChanged() { version++ }
}

internal shared class AccessibilityMetadata {
    internal let EmptyHandles []ElementHandle = []ElementHandle{}
    internal let EmptyActions []AccessibilityAction = []AccessibilityAction{}
    internal let EmptyIds []AccessibilityId = []AccessibilityId{}
    internal let EmptyNodes []AccessibilityNode = []AccessibilityNode{}
    internal let EmptyRels CoreSubA11yRelIds = CoreSubA11yRelIds()
    private var relCount int32
    internal prop HasRelationships bool { get -> Volatile.Read(&relCount) > 0 }

    private func setDecl(n Node, next Accessibility?) {
        let had = n.AccessibilityDeclaration?.Relationships != nil
        let has = next?.Relationships != nil
        if had != has {
            if has { Interlocked.Increment(&relCount) } else { Interlocked.Decrement(&relCount) }
        }
        n.AccessibilityDeclaration = next
        n.HasAccessibilityDeclaration = next != nil
    }

    internal func MoveAttachment(att AccessibilityAttachmentCell, next Node?,
        reg AccessibilityAttachmentRegistry) {
        if let prior = att.TargetNode, let src = prior.AccessibilityAttachmentSource && prior != next {
            src.Attachments.Remove(att)
            src.Registry.Nodes.Add(prior)
        }
        if let node = next {
            let src = node.AccessibilityAttachmentSource ??= AttachmentSource(Value(node), reg)
            if att.TargetNode != next { src.Attachments.Add(att) }
            src.Registry.Nodes.Add(node)
        }
        att.TargetNode = next
    }

    internal func RefreshAttachments(n Node) bool {
        guard let src = n.AccessibilityAttachmentSource else { return false }
        if n.Retired {
            n.AccessibilityAttachmentSource = nil
            return false
        }
        var next = src.Value
        src.Attachments.Sort((l, r) -> l.Depth().CompareTo(r.Depth()))
        for att in src.Attachments { next = mergeAtt(next, att.Declaration) }
        if src.Attachments.Count == 0 { n.AccessibilityAttachmentSource = nil }
        if sameA11y(Value(n), next) { return false }
        setDecl(n, next)
        return true
    }

    private func mergeAtt(prior Accessibility?, att CoreSubA11yAttach) Accessibility? {
        if att.Relationships == nil && att.Required == nil && att.Invalid == nil { return prior }
        let next = prior != nil ? Accessibility{...prior} : Accessibility{}
        if let add = att.Relationships {
            let ex = prior?.Relationships ?? AccessibilityRelationships{}
            let merged = AccessibilityRelationships{
                ActiveDescendant: add.ActiveDescendant ?? ex.ActiveDescendant }
            for i in 0 ... 6 {
                let (s0, s1) = (ex.RawSlot(i), add.RawSlot(i))
                if s1.Length == 0 { merged.SetRawSlot(i, s0) } else {
                    let res = List[ElementHandle](s0)
                    for h in s1 { if !res.Contains(h) { res.Add(h) } }
                    merged.SetRawSlot(i, res.ToArray())
                }
            }
            next.Relationships = merged
        }
        if let req = att.Required { next.Required = req }
        if let inv = att.Invalid { next.Invalid = inv }
        next.Freeze(typeof(CoreSubA11yAttach))
        return next
    }

    internal func BlobValue(b Blob) Accessibility? -> (b as Element?)?.accessibilityDeclaration
    internal func SetBlobValue(b Blob, value Accessibility?) {
        if let el = b as Element? { el.accessibilityDeclaration = value }
    }
    internal func Value(n Node) Accessibility? -> n.AccessibilityDeclaration

    internal func Sync(n Node, b Blob) bool {
        let next = (b as Element?)?.accessibilityDeclaration
        next?.Validate()
        if let src = n.AccessibilityAttachmentSource {
            if !sameA11y(src.Value, next) {
                src.Value = next
                src.Registry.Nodes.Add(n)
            }
            return false
        }
        if sameA11y(n.AccessibilityDeclaration, next) { return false }
        setDecl(n, next)
        return true
    }

    internal func Remove(n Node) {
        if let src = n.AccessibilityAttachmentSource {
            src.Registry.Nodes.Remove(n)
            n.AccessibilityAttachmentSource = nil
        }
        setDecl(n, nil)
    }
}

internal class AttachmentSource(value Accessibility?, registry AccessibilityAttachmentRegistry) {
    internal var Value Accessibility? = value
    internal let Registry AccessibilityAttachmentRegistry = registry
    internal let Attachments List[AccessibilityAttachmentCell] = List[AccessibilityAttachmentCell]()
}

internal data struct CoreSubA11yAttach(
    Content Blob, Target ElementHandle?, Relationships AccessibilityRelationships?,
    Required bool?, Invalid bool?)

internal class CoreSubA11yAttachEl : CellElement {
    private let decl CoreSubA11yAttach

    internal init(value CoreSubA11yAttach) {
        decl = value
        Key = value.Content.Key
        CellType = typeof(AccessibilityAttachmentCell)
    }

    internal override func CreateCell() Cell -> AccessibilityAttachmentCell()

    internal override func ApplyCellInput(cell Cell) {
        let target = (cell as AccessibilityAttachmentCell)!!
        if !target.Declaration.Equals(decl) {
            target.Declaration = decl
            target.RequestRebuild()
        }
    }
}

internal sealed class AccessibilityAttachmentCell : Cell, IDisposable {
    internal var Declaration CoreSubA11yAttach
    internal var TargetNode Node?
    internal var Queued bool
    private var registry AccessibilityAttachmentRegistry?
    private var handle ElementHandle?

    internal func RenderAttachment() Blob {
        Declaration.Relationships?.Freeze(typeof(CoreSubA11yAttach))
        return Declaration.Content
    }

    internal func Register(value AccessibilityAttachmentRegistry) {
        registry = value
        if handle != Declaration.Target {
            handle?.AccessibilityAttachments?.Remove(this)
            handle = Declaration.Target
            if let t = handle {
                (t.AccessibilityAttachments ??= List[AccessibilityAttachmentCell]()).Add(this)
            }
        }
        Invalidate()
    }

    internal func Invalidate() {
        if Queued || registry == nil { return }
        Queued = true
        registry!!.Pending.Add(this)
    }

    internal func Resolve() {
        let root = mountedNode
        let target = Declaration.Target?.AttachedNode() ?? root
        var anc = target
        while anc != nil && anc != root { anc = anc.Parent }
        let next = root != nil && anc != nil && target?.Retired != true ? target : nil
        AccessibilityMetadata.MoveAttachment(this, next, registry!!)
    }

    public func Dispose() {
        registry?.Pending.Remove(this)
        Queued = false
        handle?.AccessibilityAttachments?.Remove(this)
        handle = nil
        if let value = registry { AccessibilityMetadata.MoveAttachment(this, nil, value) }
        registry = nil
    }

    internal func Depth() int32 {
        var res int32
        var o = mountedOwner
        while let p = o {
            res++
            o = p.mountedOwner
        }
        var n = mountedNode?.Parent
        while let p = n {
            res++
            n = p.Parent
        }
        return res
    }
}

internal class AccessibilityAttachmentRegistry {
    internal let Pending List[AccessibilityAttachmentCell] = List[AccessibilityAttachmentCell]()
    internal let Nodes HashSet[Node] = HashSet[Node]()

    internal func Flush() bool {
        for att in Pending {
            att.Queued = false
            if !att.disposed { att.Resolve() }
        }
        Pending.Clear()
        var changed = false
        for node in Nodes { if AccessibilityMetadata.RefreshAttachments(node) { changed = true } }
        Nodes.Clear()
        return changed
    }
}

internal partial class Reconciler {
    private var semAtt AccessibilityAttachmentRegistry?

    private func attachmentRegistry() AccessibilityAttachmentRegistry {
        if let o = Owner { return o.SemanticAttachments ??= AccessibilityAttachmentRegistry() }
        return semAtt ??= AccessibilityAttachmentRegistry()
    }

    private func applySemanticAttachments() {
        let reg = if let o = Owner { o.SemanticAttachments } else { semAtt }
        if reg?.Flush() == true { MarkEffects(ReconcileEffects.Accessibility) }
    }
}

internal shared class AccessibilityNodeStates {
    internal func GetOrAdd(n Node, id AccessibilityId) RetainedAccessibilityNode {
        if let v = n.AccessibilityNodeState { return v }
        let fresh = RetainedAccessibilityNode(id)
        n.AccessibilityNodeState = fresh
        n.HasAccessibilityNodeState = true
        return fresh
    }
    internal func Get(n Node) RetainedAccessibilityNode? -> n.AccessibilityNodeState
    internal func Remove(n Node) {
        if !n.HasAccessibilityNodeState { return }
        n.AccessibilityNodeState = nil
        n.HasAccessibilityNodeState = false
    }
}

internal shared class AccessibilityButtonNames {
    internal func Get(n Node, fp uint64) string? {
        if n.Retired { return nil }
        guard let v = n.AccessibilityNodeState else { return nil }
        return v.HasCachedButtonName && v.CachedButtonNameGeneration == n.MountGeneration
            && v.CachedButtonNameHash == fp ? v.CachedButtonName : nil
    }
    internal func Set(n Node, fp uint64, name string) {
        guard let v = n.AccessibilityNodeState else { return }
        v.CachedButtonName = name
        v.CachedButtonNameHash = fp
        v.CachedButtonNameGeneration = n.MountGeneration
        v.HasCachedButtonName = true
    }
}

private func checkFrozen(frozen Type?) {
    if let o = frozen {
        throw InvalidOperationException(o.Name + " cannot be modified after it was returned to Goo")
    }
}

private func sameA11y(l Accessibility?, r Accessibility?) bool ->
    l == nil || r == nil ? l == r
        : l.D.Equals(r.D) && l.Hidden == r.Hidden && sameArray(l.RawActions, r.RawActions)
            && l.OnAction == r.OnAction && sameRels(l.Relationships, r.Relationships)

private func sameRels(l AccessibilityRelationships?, r AccessibilityRelationships?) bool {
    if l == nil || r == nil { return l == r }
    if l.ActiveDescendant != r.ActiveDescendant { return false }
    for i in 0 ... 6 { if !sameArray(l.RawSlot(i), r.RawSlot(i)) { return false } }
    return true
}

private func cloneHandles(values IReadOnlyList[ElementHandle]?, name string) []ElementHandle {
    guard let src = values else { throw ArgumentNullException(name) }
    let res = [src.Count]ElementHandle
    for i in 0 ... src.Count { res[i] = src[i] ?? throw ArgumentNullException(name) }
    return res
}

private func cloneActions(values IReadOnlyList[AccessibilityAction]?) []AccessibilityAction {
    guard let src = values else { throw ArgumentNullException("Actions") }
    let res = [src.Count]AccessibilityAction
    for i in 0 ... src.Count {
        checkEnum(int32(src[i]), int32(AccessibilityAction.ScrollIntoView), "Action")
        res[i] = src[i]
    }
    reqUnique(res, "Actions")
    return res
}

private func makeSlots[T](v []T) [][]T -> [][]T{ v, v, v, v, v, v }
private func copyArr[T](values []T) []T -> (values.Clone() as []T)!!

private func reqUnique[T](values []T, name string) {
    let cmp = EqualityComparer[T].Default
    for i in 0 ... values.Length {
        for j in i + 1 ... values.Length {
            if cmp.Equals(values[i], values[j]) { throw ArgumentException(name + " has duplicates") }
        }
    }
}

private func optNum(v float64?, name string) float64? ->
    if let n = v && !Double.IsFinite(n) { throw ArgumentOutOfRangeException(name) } else { v }
private func reqStr(v string, name string) string ->
    if v == nil { throw ArgumentNullException(name) } else { v }
private func checkScroll(v float64, name string) float64 ->
    if !Double.IsFinite(v) || v < 0.0 { throw ArgumentOutOfRangeException(name) } else { v }
private func checkEnum(v int32, max int32, name string) {
    if v < 0 || v > max { throw ArgumentOutOfRangeException(name) }
}
private func reqMin(v int32?, min int32, name string) {
    if let n = v && n < min { throw ArgumentOutOfRangeException(name) }
}

internal func sameArray[T](left []T, right []T) bool {
    if left.Length != right.Length { return false }
    let cmp = EqualityComparer[T].Default
    for i in 0 ... left.Length { if !cmp.Equals(left[i], right[i]) { return false } }
    return true
}

private func sameNodes(left List[AccessibilityNode]?, right List[AccessibilityNode]) bool {
    if left == nil { return right.Count == 0 }
    if left.Count != right.Count { return false }
    for i in 0 ... right.Count { if left[i] != right[i] { return false } }
    return true
}
