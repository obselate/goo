package Goo.Embedding

import Goo
import System
import System.Collections.Generic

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

/// Represents the retained semantic tree delivered to an AccessibilityAdapter.
public interface AccessibilityTree {
  /// Gets the published root, or nil when no visible semantic node exists.
  prop Root AccessibilityNode? { get; }
  /// Gets the monotonic version for retained-tree mutations.
  prop Version int64 { get; }
}

/// Hosts accessibility adapter attachment, semantic hit testing, and action routing for custom and embedded hosts.
public shared class AccessibilityHost {
  /// Gets the accessibility adapter attached to the window, if any.
  public func GetAdapter(window Window) AccessibilityAdapter? {
    if window == nil { throw ArgumentNullException("window") }
    return window.AccessibilityAdapter
  }

  /// Attaches or detaches a custom accessibility adapter on the window's UI thread.
  public func SetAdapter(window Window, adapter AccessibilityAdapter?) {
    if window == nil { throw ArgumentNullException("window") }
    window.AccessibilityAdapter = adapter
  }

  /// Finds the published semantic node at a point in window logical coordinates.
  public func HitTest(window Window, x float64, y float64) AccessibilityId? {
    if window == nil { throw ArgumentNullException("window") }
    return window.AccessibilityHitTest(x, y)
  }

  /// Routes one platform-neutral accessibility action to a mounted semantic node.
  public func PerformAction(window Window, id AccessibilityId, request AccessibilityActionRequest) bool {
    if window == nil { throw ArgumentNullException("window") }
    return window.PerformAccessibilityAction(id, request)
  }
}
