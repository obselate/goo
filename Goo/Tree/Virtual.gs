package Goo

import System
import System.Collections.Generic

/// Mounts the items placed by a VirtualSource. It scrolls content coordinates.
/// Overriding the list role or clearing Accessibility forwards item position to content.
public class Virtual : Element {
  private var source VirtualSource?

  internal override func coreBlob() { }

  /// Gets or sets the required item policy. Set a new immutable source on each build.
  public prop Source VirtualSource {
    get -> source ?? throw InvalidOperationException("Virtual.Source is required")
    set {
      CheckMutable()
      source = value
    }
  }

  /// Gets or sets the gap between rows and columns.
  public prop Gap Length? { get -> styleStorage.GetLength(StyleField.Gap); set {
    styleStorage.SetLength(StyleField.Gap, value, "Gap", false, true, false)
    onEntriesMutated()
  } }
  /// Gets or sets the gap between rows.
  public prop RowGap Length? { get -> styleStorage.GetLength(StyleField.RowGap); set {
    styleStorage.SetLength(StyleField.RowGap, value, "RowGap", false, true, false)
    onEntriesMutated()
  } }
  /// Gets or sets the gap between columns.
  public prop ColumnGap Length? { get -> styleStorage.GetLength(StyleField.ColumnGap); set {
    styleStorage.SetLength(StyleField.ColumnGap, value, "ColumnGap", false, true, false)
    onEntriesMutated()
  } }
  /// Gets or sets the main-axis direction.
  public prop FlexDirection FlexDirection? {
    get -> if let o = styleStorage.GetEnumOrdinal(StyleField.FlexDirection) { FlexDirection(o) } else { nil }
    set {
      styleStorage.SetEnum(StyleField.FlexDirection, if let v = value { int32(v) } else { nil }, int32(FlexDirection.RowReverse), "FlexDirection")
      onEntriesMutated()
    }
  }
  /// Gets or sets whether items wrap onto multiple lines.
  public prop FlexWrap FlexWrap? {
    get -> if let o = styleStorage.GetEnumOrdinal(StyleField.FlexWrap) { FlexWrap(o) } else { nil }
    set {
      styleStorage.SetEnum(StyleField.FlexWrap, if let v = value { int32(v) } else { nil }, int32(FlexWrap.WrapReverse), "FlexWrap")
      onEntriesMutated()
    }
  }
  /// Gets or sets scrollbar presentation on both axes.
  public prop Scrollbar Scrollbar? { get -> styleStorage.GetScrollbarPair(); set {
    styleStorage.SetScrollbarPair(value)
    onEntriesMutated()
  } }
  /// Gets or sets horizontal scrollbar presentation.
  public prop ScrollbarX Scrollbar? { get -> styleStorage.GetScrollbar(StyleField.ScrollbarX); set {
    styleStorage.SetScrollbar(StyleField.ScrollbarX, value)
    onEntriesMutated()
  } }
  /// Gets or sets vertical scrollbar presentation.
  public prop ScrollbarY Scrollbar? { get -> styleStorage.GetScrollbar(StyleField.ScrollbarY); set {
    styleStorage.SetScrollbar(StyleField.ScrollbarY, value)
    onEntriesMutated()
  } }

  /// Initializes a list element that scrolls on both axes. Source must be set before mounting.
  public init() : base(BlobKind.Virtual) { }

  /// Initializes a list element with its item policy.
  public init(source VirtualSource) : base(BlobKind.Virtual) {
    if source == nil { throw ArgumentNullException("source") }
    this.source = source
  }

  /// Initializes a fixed-extent virtualized list.
  public init(count int32, itemExtent float64, renderItem Func[int32, Blob],
    axis LayoutAxis = LayoutAxis.Vertical) : base(BlobKind.Virtual) {
    this.source = FixedVirtualListSource(count, itemExtent, renderItem, axis)
  }

  /// Initializes a variable-extent virtualized list.
  public init(count int32, itemExtent Func[int32, float64], renderItem Func[int32, Blob],
    axis LayoutAxis = LayoutAxis.Vertical) : base(BlobKind.Virtual) {
    this.source = VariableVirtualListSource(count, itemExtent, renderItem, axis)
  }

  shared {
    /// Creates a fixed-extent virtualized list element.
    /// @param count Total item count (must be non-negative).
    /// @param itemExtent Fixed item height (vertical) or width (horizontal) in layout units.
    /// @param renderItem Callback building one item Blob for a zero-based index.
    /// @param axis Scroll axis (default Vertical).
    /// @returns A configured Virtual element.
    public func List(count int32, itemExtent float64, renderItem Func[int32, Blob],
      axis LayoutAxis = LayoutAxis.Vertical) Virtual ->
      Virtual(count, itemExtent, renderItem, axis)

    /// Creates a variable-extent virtualized list element.
    /// @param count Total item count (must be non-negative).
    /// @param itemExtent Callback returning the positive finite extent of each zero-based item.
    /// @param renderItem Callback building one item Blob for a zero-based index.
    /// @param axis Scroll axis (default Vertical).
    /// @returns A configured Virtual element.
    public func List(count int32, itemExtent Func[int32, float64], renderItem Func[int32, Blob],
      axis LayoutAxis = LayoutAxis.Vertical) Virtual ->
      Virtual(count, itemExtent, renderItem, axis)
  }
}

/// Supplies the inputs of one build of a Virtual element. Implementations must be immutable.
public interface VirtualSource {
  /// Returns the state that places the items of this source.
  func State(current VirtualState?) VirtualState;
}

/// Selects an item's alignment in the viewport.
public enum ScrollAlignment { Start; Center; End; Nearest }

/// Stores a visible virtual item's key and signed position inside the viewport.
public struct VirtualScrollAnchor : IEquatable[VirtualScrollAnchor] {
  private var key string?
  private var offset Point

  /// Initializes a scroll anchor with key and viewport offset.
  public init(key string, offset Point) {
    this.key = key ?? ""
    this.offset = offset
  }

  /// Gets or initializes the stable item key.
  public prop Key string { get -> key ?? ""; init -> key = value ?? "" }
  /// Gets or initializes the item's position relative to the viewport origin.
  public prop Offset Point { get -> offset; init -> offset = value }

  /// Reports whether this anchor equals another.
  public func Equals(other VirtualScrollAnchor) bool ->
    String.Equals(Key, other.Key, StringComparison.Ordinal) && offset == other.offset

  /// Reports whether this anchor equals another object.
  public override func Equals(obj object?) bool -> if obj is VirtualScrollAnchor other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Key, offset)
}

/// Reports whether two virtual scroll anchors are equal.
public func (left VirtualScrollAnchor) operator == (right VirtualScrollAnchor) bool -> left.Equals(right)

/// Reports whether two virtual scroll anchors differ.
public func (left VirtualScrollAnchor) operator != (right VirtualScrollAnchor) bool -> !left.Equals(right)

/// Places the items of one mounted Virtual element. Goo retains one state for each element.
public abstract class VirtualState : IDisposable {
  /// Creates a virtual state instance.
  protected init() { }

  /// Adds each item to mount and sets the content size. All changes must stay pending until Commit.
  public open func Realize(viewport VirtualViewport, output VirtualOutput);

  /// Reports whether the committed items no longer agree with the viewport.
  public open func NeedsRealize(viewport VirtualViewport) bool;

  /// Returns the scroll offset that puts an item at the start of the viewport.
  public open func OffsetOf(viewport VirtualViewport, key string) Point? -> nil

  /// Returns an item's content bounds, using estimates until it is measured.
  public open func BoundsOf(viewport VirtualViewport, key string) ElementRect? {
    guard let offset = OffsetOf(viewport, key) else { return nil }
    for i in 0 ... viewport.ChildCount {
      let child = viewport.Child(i)
      if child.Key == key {
        return ElementRect{ X: offset.X, Y: offset.Y, Width: child.Size.Width, Height: child.Size.Height }
      }
    }
    return ElementRect{ X: offset.X, Y: offset.Y }
  }

  /// Makes the result of the last Realize current. Goo calls it after the items are mounted.
  public open func Commit() { }

  /// Discards the result of the last Realize and all pending inputs. Goo calls it when the items fail to mount.
  public open func Cancel() { }

  /// Releases the state when the element unmounts or when a different state replaces this one.
  public open func Dispose() { }
}

/// Describes a mounted item of a Virtual element.
public struct VirtualChild : IEquatable[VirtualChild] {
  private var key string?
  private var size LayoutSize
  private var measured bool

  /// Initializes a mounted virtual item description.
  public init(key string, size LayoutSize, measured bool) {
    this.key = key ?? ""
    this.size = size
    this.measured = measured
  }

  /// Gets or initializes the stable key of the item.
  public prop Key string { get -> key ?? ""; init -> key = value ?? "" }
  /// Gets or initializes the size of the item from its last layout.
  public prop Size LayoutSize { get -> size; init -> size = value }
  /// Gets or initializes whether Size is the result of a layout of the current content.
  public prop Measured bool { get -> measured; init -> measured = value }

  /// Reports whether this child snapshot equals another.
  public func Equals(other VirtualChild) bool ->
    String.Equals(Key, other.Key, StringComparison.Ordinal) && size == other.size && measured == other.measured

  /// Reports whether this child snapshot equals another object.
  public override func Equals(obj object?) bool -> if obj is VirtualChild other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Key, size, measured)
}

/// Reports whether two virtual child snapshots are equal.
public func (left VirtualChild) operator == (right VirtualChild) bool -> left.Equals(right)

/// Reports whether two virtual child snapshots differ.
public func (left VirtualChild) operator != (right VirtualChild) bool -> !left.Equals(right)

/// Places one item of a Virtual element.
public struct VirtualItem : IEquatable[VirtualItem] {
  private var key string?
  private var index int32
  private var x float64
  private var y float64
  private var width float64?
  private var height float64?
  private var content Blob?

  /// Initializes a virtual item placement.
  public init(key string, index int32, x float64, y float64, content Blob? = nil,
    width float64? = nil, height float64? = nil) {
    if index < 0 { throw ArgumentOutOfRangeException("index") }
    if !Single.IsFinite(float32(x)) { throw ArgumentOutOfRangeException("x") }
    if !Single.IsFinite(float32(y)) { throw ArgumentOutOfRangeException("y") }
    this.key = key ?? ""
    this.index = index
    this.x = x
    this.y = y
    this.content = content
    this.width = width
    this.height = height
  }

  /// Gets or initializes the stable, nonempty key, unique among the items of one Realize call.
  public prop Key string { get -> key ?? ""; init -> key = value ?? "" }
  /// Gets or initializes the zero-based position of the item in the whole collection.
  public prop Index int32 {
    get -> index
    init {
      if value < 0 { throw ArgumentOutOfRangeException("Index") }
      index = value
    }
  }
  /// Gets or initializes the horizontal content coordinate.
  public prop X float64 {
    get -> x
    init {
      if !Single.IsFinite(float32(value)) { throw ArgumentOutOfRangeException("X") }
      x = value
    }
  }
  /// Gets or initializes the vertical content coordinate.
  public prop Y float64 {
    get -> y
    init {
      if !Single.IsFinite(float32(value)) { throw ArgumentOutOfRangeException("Y") }
      y = value
    }
  }
  /// Gets or initializes the width. Nil takes the width from the content.
  public prop Width float64? { get -> width; init -> width = value }
  /// Gets or initializes the height. Nil takes the height from the content.
  public prop Height float64? { get -> height; init -> height = value }
  /// Gets or initializes the content to mount. Nil keeps the content mounted for this key.
  public prop Content Blob? { get -> content; init -> content = value }

  /// Reports whether this item placement equals another.
  public func Equals(other VirtualItem) bool ->
    String.Equals(Key, other.Key, StringComparison.Ordinal) && index == other.index
      && x.Equals(other.x) && y.Equals(other.y)
      && EqualityComparer[float64?].Default.Equals(width, other.width) && EqualityComparer[float64?].Default.Equals(height, other.height)
      && Object.Equals(content, other.content)

  /// Reports whether this item placement equals another object.
  public override func Equals(obj object?) bool -> if obj is VirtualItem other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Key, index, x, y, width, height, content)
}

/// Reports whether two virtual items are equal.
public func (left VirtualItem) operator == (right VirtualItem) bool -> left.Equals(right)

/// Reports whether two virtual items differ.
public func (left VirtualItem) operator != (right VirtualItem) bool -> !left.Equals(right)

/// Describes a Virtual element to its state. Access outside the call that receives it throws.
public class VirtualViewport {
  private var node Node?
  private var focused int32

  internal init() { }

  internal func Bind(n Node?) Node? {
    let previous = node
    node = n
    if let current = n { Virtualization.State(current)?.RefreshPixelScale() }
    focused = -2
    return previous
  }

  private func bound() Node {
    guard let n = node else { throw InvalidOperationException("VirtualViewport is valid only during a VirtualState call") }
    return n
  }

  /// Gets the size of the visible content area.
  public prop Size LayoutSize {
    get {
      let n = bound()
      return LayoutSize(float64(BoxGeometry.ViewportWidth(n)), float64(BoxGeometry.ViewportHeight(n)))
    }
  }
  /// Gets the device pixels per layout unit used to round layout in this window.
  public prop PixelScale float64 { get -> float64(Virtualization.State(bound())?.Owner?.RenderScale.X ?? 1.0F) }
  /// Gets the generation of the effective retained context during this callback.
  public prop ContextVersion int64 { get -> Virtualization.State(bound())?.ContextVersion ?? 0L }
  /// Gets the current scroll offset.
  public prop ScrollOffset Point {
    get {
      let n = bound()
      return Point{ X: float64(n.ScrollX), Y: float64(n.ScrollY) }
    }
  }
  /// Gets the first visible mounted item and its signed position after layout.
  public prop VisibleAnchor VirtualScrollAnchor? {
    get {
      let n = bound()
      return Virtualization.State(n)?.VisibleAnchor(n)
    }
  }
  /// Gets the resolved gap between rows.
  public prop RowGap float64 {
    get {
      let n = bound()
      return float64(virtualGap(n.RowGap, n.Gap, BoxGeometry.ViewportWidth(n)))
    }
  }
  /// Gets the resolved gap between columns.
  public prop ColumnGap float64 {
    get {
      let n = bound()
      return float64(virtualGap(n.ColumnGap, n.Gap, BoxGeometry.ViewportWidth(n)))
    }
  }
  /// Gets the authored flex direction.
  public prop Direction FlexDirection { get -> bound().FlexDirection }
  /// Gets the authored flex wrap.
  public prop Wrap FlexWrap { get -> bound().FlexWrap }
  /// Gets the number of mounted items.
  public prop ChildCount int32 { get -> bound().Children.Count }
  /// Gets the index of the mounted item that contains keyboard focus, or -1.
  public prop FocusedChild int32 {
    get {
      let n = bound()
      if focused == -2 {
        focused = -1
        for i in 0 ... n.Children.Count {
          if virtualHasFocus(n.Children[i]) {
            focused = i
            break
          }
        }
      }
      return focused
    }
  }

  /// Gets a mounted item.
  public func Child(index int32) VirtualChild {
    let child = bound().Children[index]
    var size = LayoutSize(float64(child.Rect.W), float64(child.Rect.H))
    var measured = false
    if child.LogicalLayout.Valid {
      size = LayoutSize(float64(child.LogicalLayout.Raw.W), float64(child.LogicalLayout.Raw.H))
      measured = child.FlexMeasures.HasCommitted
    }
    return VirtualChild(child.Key ?? "", size, measured)
  }
}

/// Receives the result of a VirtualState.Realize call. Access outside that call throws.
public class VirtualOutput {
  private var owner VirtualNodeState?
  private var contentSize LayoutSize
  private var itemCount int32
  private var scrollOffset Point?
  private var anchorKey string?

  internal init() { }

  internal func Bind(state VirtualNodeState?) {
    owner = state
    contentSize = LayoutSize(0.0, 0.0)
    itemCount = 0
    scrollOffset = nil
    anchorKey = nil
  }

  private func bound() VirtualNodeState {
    guard let state = owner else { throw InvalidOperationException("VirtualOutput is valid only during VirtualState.Realize") }
    return state
  }

  /// Gets or sets the finite, nonnegative size of the whole content, which sets the scroll range.
  public prop ContentSize LayoutSize {
    get {
      bound()
      return contentSize
    }
    set {
      bound()
      contentSize = value
    }
  }
  /// Gets or sets the number of items in the whole collection, for accessibility.
  public prop ItemCount int32 {
    get {
      bound()
      return itemCount
    }
    set {
      bound()
      if value < 0 { throw ArgumentOutOfRangeException("ItemCount") }
      itemCount = value
    }
  }
  /// Gets or sets the scroll offset to apply together with the items. Nil keeps the current offset.
  public prop ScrollOffset Point? {
    get {
      bound()
      return scrollOffset
    }
    set {
      bound()
      if let pt = value && (!Single.IsFinite(float32(pt.X)) || !Single.IsFinite(float32(pt.Y))) {
        throw ArgumentOutOfRangeException("ScrollOffset")
      }
      scrollOffset = value
    }
  }
  /// Gets or sets the visible item whose retained descendants keep their vertical position after layout.
  public prop AnchorKey string? {
    get {
      bound()
      return anchorKey
    }
    set {
      bound()
      anchorKey = value
    }
  }

  /// Adds an item to mount. Goo places it and keys it.
  public func Add(item VirtualItem) { bound().Add(item) }
}

internal func virtualHasFocus(n Node) bool {
  if n.Focused { return true }
  for i in 0 ... n.Children.Count { if virtualHasFocus(n.Children[i]) { return true } }
  return false
}

internal sealed class FixedVirtualListSource : VirtualSource {
  internal let Count int32
  internal let ItemExtent float64
  internal let RenderItem Func[int32, Blob]
  internal let Axis LayoutAxis

  internal init(count int32, itemExtent float64, renderItem Func[int32, Blob], axis LayoutAxis) {
    if count < 0 { throw ArgumentOutOfRangeException("count") }
    if !Double.IsFinite(itemExtent) || itemExtent <= 0.0 { throw ArgumentOutOfRangeException("itemExtent") }
    if Object.ReferenceEquals(renderItem, nil) { throw ArgumentNullException("renderItem") }
    if !Enum.IsDefined(axis) { throw ArgumentOutOfRangeException("axis") }
    Count = count
    ItemExtent = itemExtent
    RenderItem = renderItem
    Axis = axis
  }

  public func State(current VirtualState?) VirtualState {
    if let existing = current as FixedVirtualListState? {
      existing.Update(this)
      return existing
    }
    return FixedVirtualListState(this)
  }
}

internal sealed class FixedVirtualListState : VirtualState {
  private const Overscan int32 = 2
  private var active FixedVirtualListSource
  private var committedFirst int32 = -1
  private var committedLast int32 = -1
  private var committedCross float64 = -1.0
  private var committedCount int32 = -1
  private var committedExtent float64 = -1.0
  private var committedAxis LayoutAxis = LayoutAxis.Vertical
  private var pendingFirst int32 = -1
  private var pendingLast int32 = -1
  private var pendingCross float64 = -1.0
  private var dirty bool = true

  internal init(source FixedVirtualListSource) {
    active = source
  }

  internal func Update(source FixedVirtualListSource) {
    active = source
    dirty = true
  }

  private func computeRange(viewport VirtualViewport, out first int32, out last int32, out cross float64) {
    let vertical = active.Axis == LayoutAxis.Vertical
    let scroll = vertical ? viewport.ScrollOffset.Y : viewport.ScrollOffset.X
    let viewMain = vertical ? viewport.Size.Height : viewport.Size.Width
    cross = vertical ? viewport.Size.Width : viewport.Size.Height
    if active.Count == 0 {
      first = 0
      last = -1
      return
    }
    let rawFirst = int32(Math.Floor(Math.Max(0.0, scroll) / active.ItemExtent)) - Overscan
    let rawLast = int32(Math.Ceiling((Math.Max(0.0, scroll) + Math.Max(0.0, viewMain)) / active.ItemExtent)) + Overscan
    first = Math.Clamp(rawFirst, 0, active.Count - 1)
    last = Math.Clamp(rawLast, 0, active.Count - 1)
  }

  public override func NeedsRealize(viewport VirtualViewport) bool {
    if dirty || committedCount != active.Count || committedExtent != active.ItemExtent || committedAxis != active.Axis {
      return true
    }
    computeRange(viewport, out var first, out var last, out var cross)
    return first != committedFirst || last != committedLast || cross != committedCross
  }

  public override func Realize(viewport VirtualViewport, output VirtualOutput) {
    computeRange(viewport, out var first, out var last, out var cross)
    pendingFirst = first
    pendingLast = last
    pendingCross = cross
    let vertical = active.Axis == LayoutAxis.Vertical
    let totalMain = float64(active.Count) * active.ItemExtent
    output.ItemCount = active.Count
    output.ContentSize = vertical ? LayoutSize(cross, totalMain) : LayoutSize(totalMain, cross)
    if last < first { return }
    for i in first ... (last + 1) {
      let pos = float64(i) * active.ItemExtent
      let blob = active.RenderItem(i)
      if vertical {
        output.Add(VirtualItem(i.ToString(), i, 0.0, pos, blob, cross > 0.0 ? cross : nil, active.ItemExtent))
      } else {
        output.Add(VirtualItem(i.ToString(), i, pos, 0.0, blob, active.ItemExtent, cross > 0.0 ? cross : nil))
      }
    }
  }

  public override func OffsetOf(viewport VirtualViewport, key string) Point? {
    if !Int32.TryParse(key, out var index) || index < 0 || index >= active.Count { return nil }
    let pos = float64(index) * active.ItemExtent
    return active.Axis == LayoutAxis.Vertical ? Point{ X: 0.0, Y: pos } : Point{ X: pos, Y: 0.0 }
  }

  public override func Commit() {
    committedFirst = pendingFirst
    committedLast = pendingLast
    committedCross = pendingCross
    committedCount = active.Count
    committedExtent = active.ItemExtent
    committedAxis = active.Axis
    dirty = false
  }
}

internal sealed class VariableVirtualListSource : VirtualSource {
  internal let Count int32
  internal let ItemExtent Func[int32, float64]
  internal let RenderItem Func[int32, Blob]
  internal let Axis LayoutAxis
  internal let Offsets []float64

  internal init(count int32, itemExtent Func[int32, float64], renderItem Func[int32, Blob], axis LayoutAxis) {
    if count < 0 { throw ArgumentOutOfRangeException("count") }
    if Object.ReferenceEquals(itemExtent, nil) { throw ArgumentNullException("itemExtent") }
    if Object.ReferenceEquals(renderItem, nil) { throw ArgumentNullException("renderItem") }
    if !Enum.IsDefined(axis) { throw ArgumentOutOfRangeException("axis") }
    Count = count
    ItemExtent = itemExtent
    RenderItem = renderItem
    Axis = axis
    let offsets = [count + 1]float64
    var acc = 0.0
    for i in 0 ... count {
      let ext = itemExtent(i)
      if !Double.IsFinite(ext) || ext < 0.0 { throw ArgumentOutOfRangeException("itemExtent") }
      acc += ext
      offsets[i + 1] = acc
    }
    Offsets = offsets
  }

  public func State(current VirtualState?) VirtualState {
    if let existing = current as VariableVirtualListState? {
      existing.Update(this)
      return existing
    }
    return VariableVirtualListState(this)
  }
}

internal sealed class VariableVirtualListState : VirtualState {
  private const Overscan int32 = 2
  private var active VariableVirtualListSource
  private var committedFirst int32 = -1
  private var committedLast int32 = -1
  private var committedCross float64 = -1.0
  private var dirty bool = true
  private var pendingFirst int32 = -1
  private var pendingLast int32 = -1
  private var pendingCross float64 = -1.0

  internal init(source VariableVirtualListSource) {
    active = source
  }

  internal func Update(source VariableVirtualListSource) {
    active = source
    dirty = true
  }

  private func findIndex(offset float64) int32 {
    let offsets = active.Offsets
    var lo = 0
    var hi = active.Count
    while lo < hi {
      let mid = lo + ((hi - lo) >> 1)
      if offsets[mid + 1] <= offset { lo = mid + 1 } else { hi = mid }
    }
    return Math.Clamp(lo, 0, active.Count - 1)
  }

  private func computeRange(viewport VirtualViewport, out first int32, out last int32, out cross float64) {
    let vertical = active.Axis == LayoutAxis.Vertical
    let scroll = Math.Max(0.0, vertical ? viewport.ScrollOffset.Y : viewport.ScrollOffset.X)
    let viewMain = Math.Max(0.0, vertical ? viewport.Size.Height : viewport.Size.Width)
    cross = vertical ? viewport.Size.Width : viewport.Size.Height
    if active.Count == 0 {
      first = 0
      last = -1
      return
    }
    first = Math.Clamp(findIndex(scroll) - Overscan, 0, active.Count - 1)
    last = Math.Clamp(findIndex(scroll + viewMain) + Overscan, 0, active.Count - 1)
  }

  public override func NeedsRealize(viewport VirtualViewport) bool {
    if dirty { return true }
    computeRange(viewport, out var first, out var last, out var cross)
    return first != committedFirst || last != committedLast || cross != committedCross
  }

  public override func Realize(viewport VirtualViewport, output VirtualOutput) {
    computeRange(viewport, out var first, out var last, out var cross)
    pendingFirst = first
    pendingLast = last
    pendingCross = cross
    let vertical = active.Axis == LayoutAxis.Vertical
    let totalMain = active.Offsets[active.Count]
    output.ItemCount = active.Count
    output.ContentSize = vertical ? LayoutSize(cross, totalMain) : LayoutSize(totalMain, cross)
    if last < first { return }
    for i in first ... (last + 1) {
      let pos = active.Offsets[i]
      let ext = active.Offsets[i + 1] - pos
      let blob = active.RenderItem(i)
      if vertical {
        output.Add(VirtualItem(i.ToString(), i, 0.0, pos, blob, cross > 0.0 ? cross : nil, ext))
      } else {
        output.Add(VirtualItem(i.ToString(), i, pos, 0.0, blob, ext, cross > 0.0 ? cross : nil))
      }
    }
  }

  public override func OffsetOf(viewport VirtualViewport, key string) Point? {
    if !Int32.TryParse(key, out var index) || index < 0 || index >= active.Count { return nil }
    let pos = active.Offsets[index]
    return active.Axis == LayoutAxis.Vertical ? Point{ X: 0.0, Y: pos } : Point{ X: pos, Y: 0.0 }
  }

  public override func Commit() {
    committedFirst = pendingFirst
    committedLast = pendingLast
    committedCross = pendingCross
    dirty = false
  }
}
