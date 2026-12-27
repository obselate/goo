package Goo

import System
import System.Collections.Generic

/// Mounts the items placed by a VirtualSource. It scrolls content coordinates.
/// Overriding the list role or clearing Accessibility forwards item position to content.
public class Virtual : Element {
  private var source VirtualSource?
  internal prop IsList bool { get -> source is CoreSubTreeVirtualListSource }

  internal override func coreBlob() { }

  /// Gets or sets the required item policy. Set a new immutable source on each build.
  public prop Source VirtualSource {
    get -> source ?? throw InvalidOperationException("Virtual.Source is required")
    set -> setMut(&source, value) }

  /// Gets or sets the gap between rows and columns.
  public prop Gap Length? { get -> elGap set -> elGap = value }
  /// Gets or sets the gap between rows.
  public prop RowGap Length? { get -> elRowGap set -> elRowGap = value }
  /// Gets or sets the gap between columns.
  public prop ColumnGap Length? { get -> elColGap set -> elColGap = value }
  /// Gets or sets the main-axis direction that a source reads from VirtualViewport.
  /// Virtual.List takes its direction from axis and throws InvalidOperationException.
  public prop FlexDirection FlexDirection? { get -> elFlexDir set -> elFlexDir = value }
  /// Gets or sets the item wrapping that a source reads from VirtualViewport.
  /// Virtual.List does not wrap and throws InvalidOperationException.
  public prop FlexWrap FlexWrap? { get -> elFlexWrap set -> elFlexWrap = value }
  /// Gets or sets scrollbar presentation on both axes.
  public prop Scrollbar Scrollbar? { get -> elScroll set -> elScroll = value }
  /// Gets or sets horizontal scrollbar presentation.
  public prop ScrollbarX Scrollbar? { get -> elScrollX set -> elScrollX = value }
  /// Gets or sets vertical scrollbar presentation.
  public prop ScrollbarY Scrollbar? { get -> elScrollY set -> elScrollY = value }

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
    source = CoreSubTreeVirtualListSource(count, itemExtent, renderItem, axis)
  }

  /// Initializes a variable-extent virtualized list.
  public init(count int32, itemExtent Func[int32, float64], renderItem Func[int32, Blob],
    axis LayoutAxis = LayoutAxis.Vertical) : base(BlobKind.Virtual) {
    source = CoreSubTreeVirtualListSource(count, itemExtent, renderItem, axis)
  }

  shared {
    /// Creates a fixed-extent virtualized list element.
    /// @param count Total item count (must be non-negative).
    /// @param itemExtent Fixed item height (vertical) or width (horizontal) in layout units.
    /// @param renderItem Callback building one item Blob for a zero-based index.
    /// @param axis Scroll axis (default Vertical).
    /// @returns A configured Virtual element.
    public func List(count int32, itemExtent float64, renderItem Func[int32, Blob],
      axis LayoutAxis = LayoutAxis.Vertical) Virtual -> Virtual(count, itemExtent, renderItem, axis)

    /// Creates a variable-extent virtualized list element.
    /// @param count Total item count (must be non-negative).
    /// @param itemExtent Callback returning the finite extent of each zero-based item. Zero is allowed, negative values are not.
    /// @param renderItem Callback building one item Blob for a zero-based index.
    /// @param axis Scroll axis (default Vertical).
    /// @returns A configured Virtual element.
    public func List(count int32, itemExtent Func[int32, float64], renderItem Func[int32, Blob],
      axis LayoutAxis = LayoutAxis.Vertical) Virtual -> Virtual(count, itemExtent, renderItem, axis)
  }
}

/// Supplies the inputs of one build of a Virtual element. Implementations must be immutable.
public interface VirtualSource {
  /// Returns the state that places the items of this source.
  func State(current VirtualState?) VirtualState;
}

/// Selects an item's alignment in the viewport.
public enum ScrollAlignment {
  Start;
  Center;
  End;
  Nearest;
}

/// Stores a visible virtual item's key and signed position inside the viewport.
public struct VirtualScrollAnchor : IEquatable[VirtualScrollAnchor] {
  private var key string?

  /// Initializes a scroll anchor with key and viewport offset.
  public init(key string, offset Point) {
    this.key = key
    Offset = offset
  }

  /// Gets or initializes the stable item key.
  public prop Key string { get -> key ?? "" init -> key = value }
  internal prop HasKey bool { get -> key != nil }
  /// Gets or initializes the item's position relative to the viewport origin.
  public prop Offset Point { get; init }

  /// Reports whether this anchor equals another.
  public func Equals(other VirtualScrollAnchor) bool ->
    String.Equals(Key, other.Key, StringComparison.Ordinal) && Offset == other.Offset
  /// Reports whether this anchor equals another object.
  public override func Equals(obj object?) bool ->
    if obj is VirtualScrollAnchor other { Equals(other) } else { false }
  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Key, Offset)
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
    guard let off = OffsetOf(viewport, key) else { return nil }
    for i in 0 ... viewport.ChildCount {
      let c = viewport.Child(i)
      if c.Key == key { return ElementRect(off.X, off.Y, c.Size.Width, c.Size.Height) }
    }
    return ElementRect{ X: off.X, Y: off.Y }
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

  /// Initializes a mounted virtual item description.
  public init(key string, size LayoutSize, measured bool) {
    this.key = key ?? ""
    Size = size
    Measured = measured
  }

  /// Gets or initializes the stable key of the item.
  public prop Key string { get -> key ?? "" init -> key = value ?? "" }
  /// Gets or initializes the size of the item from its last layout.
  public prop Size LayoutSize { get; init }
  /// Gets or initializes whether Size is the result of a layout of the current content.
  public prop Measured bool { get; init }

  /// Reports whether this child snapshot equals another.
  public func Equals(other VirtualChild) bool ->
    String.Equals(Key, other.Key, StringComparison.Ordinal) && Size == other.Size && Measured == other.Measured
  /// Reports whether this child snapshot equals another object.
  public override func Equals(obj object?) bool ->
    if obj is VirtualChild other { Equals(other) } else { false }
  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Key, Size, Measured)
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

  /// Initializes a virtual item placement.
  public init(key string, index int32, x float64, y float64, content Blob? = nil,
    width float64? = nil, height float64? = nil) {
    if index < 0 { throw ArgumentOutOfRangeException("index") }
    if !Single.IsFinite(float32(x)) { throw ArgumentOutOfRangeException("x") }
    if !Single.IsFinite(float32(y)) { throw ArgumentOutOfRangeException("y") }
    this.key = key
    this.index = index
    this.x = x
    this.y = y
    Content = content
    Width = width
    Height = height
  }

  /// Gets or initializes the stable key, unique among the items of one Realize call.
  public prop Key string { get -> key ?? "" init -> key = value }
  internal prop HasKey bool { get -> key != nil }
  /// Gets or initializes the zero-based position of the item in the whole collection.
  public prop Index int32 { get -> index
    init { if value < 0 { throw ArgumentOutOfRangeException("Index") }
      index = value } }
  /// Gets or initializes the horizontal content coordinate.
  public prop X float64 { get -> x
    init { if !Single.IsFinite(float32(value)) { throw ArgumentOutOfRangeException("X") }
      x = value } }
  /// Gets or initializes the vertical content coordinate.
  public prop Y float64 { get -> y
    init { if !Single.IsFinite(float32(value)) { throw ArgumentOutOfRangeException("Y") }
      y = value } }
  /// Gets or initializes the width. Nil takes the width from the content.
  public prop Width float64? { get; init }
  /// Gets or initializes the height. Nil takes the height from the content.
  public prop Height float64? { get; init }
  /// Gets or initializes the content to mount. Nil keeps the content mounted for this key.
  public prop Content Blob? { get; init }

  /// Reports whether this item placement equals another.
  public func Equals(other VirtualItem) bool ->
    String.Equals(Key, other.Key, StringComparison.Ordinal) && index == other.index
      && x.Equals(other.x) && y.Equals(other.y)
      && EqualityComparer[float64?].Default.Equals(Width, other.Width)
      && EqualityComparer[float64?].Default.Equals(Height, other.Height)
      && Object.Equals(Content, other.Content)
  /// Reports whether this item placement equals another object.
  public override func Equals(obj object?) bool ->
    if obj is VirtualItem other { Equals(other) } else { false }
  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Key, index, x, y, Width, Height, Content)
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
    let prev = node
    node = n
    if let cur = n { Virtualization.State(cur)?.RefreshPixelScale() }
    focused = -2
    return prev
  }

  private func bound() Node ->
    node ?? throw InvalidOperationException("VirtualViewport is valid only during a VirtualState call")

  /// Gets the size of the visible content area.
  public prop Size LayoutSize {
    get { let n = bound()
      return LayoutSize(float64(BoxGeometry.ViewportWidth(n)), float64(BoxGeometry.ViewportHeight(n))) } }
  /// Gets the device pixels per layout unit used to round layout in this window.
  public prop PixelScale float64 {
    get -> float64(Virtualization.State(bound())?.Owner?.RenderScale.X ?? 1.0F) }
  /// Gets the generation of the effective retained context during this callback.
  public prop ContextVersion int64 { get -> Virtualization.State(bound())?.ContextVersion ?? 0L }
  /// Gets the current scroll offset.
  public prop ScrollOffset Point {
    get { let n = bound()
      return Point{ X: float64(n.ScrollX), Y: float64(n.ScrollY) } } }
  /// Gets the first visible mounted item and its signed position after layout.
  public prop VisibleAnchor VirtualScrollAnchor? {
    get { let n = bound()
      return Virtualization.State(n)?.VisibleAnchor(n) } }
  /// Gets the resolved gap between rows.
  public prop RowGap float64 {
    get { let n = bound()
      return float64(virtualGap(n.RowGap, BoxGeometry.ViewportWidth(n))) } }
  /// Gets the resolved gap between columns.
  public prop ColumnGap float64 {
    get { let n = bound()
      return float64(virtualGap(n.ColumnGap, BoxGeometry.ViewportWidth(n))) } }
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
        for i in 0 ... n.Children.Count { if virtualHasFocus(n.Children[i]) { focused = i
          break } }
      }
      return focused
    }
  }

  /// Gets a mounted item.
  public func Child(index int32) VirtualChild {
    let c = bound().Children[index]
    let valid = c.LogicalLayout.Valid
    let sz = valid
      ? LayoutSize(float64(c.LogicalLayout.Raw.W), float64(c.LogicalLayout.Raw.H))
      : LayoutSize(float64(c.Rect.W), float64(c.Rect.H))
    return VirtualChild(c.Key ?? "", sz, valid && c.FlexMeasures.HasCommitted)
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

  private func bound() VirtualNodeState ->
    owner ?? throw InvalidOperationException("VirtualOutput is valid only during VirtualState.Realize")

  private func getB[T](value T) T {
    bound()
    return value
  }
  private func setB[T](ref slot T, value T) {
    bound()
    slot = value
  }

  /// Gets or sets the finite, nonnegative size of the whole content, which sets the scroll range.
  public prop ContentSize LayoutSize { get -> getB(contentSize) set -> setB(&contentSize, value) }
  /// Gets or sets the number of items in the whole collection, for accessibility.
  public prop ItemCount int32 { get -> getB(itemCount)
    set { bound()
      if value < 0 { throw ArgumentOutOfRangeException("ItemCount") }
      itemCount = value } }
  /// Gets or sets the scroll offset to apply together with the items. Nil keeps the current offset.
  public prop ScrollOffset Point? { get -> getB(scrollOffset)
    set { bound()
      if let pt = value && (!Single.IsFinite(float32(pt.X)) || !Single.IsFinite(float32(pt.Y))) {
        throw ArgumentOutOfRangeException("ScrollOffset")
      }
      scrollOffset = value } }
  /// Gets or sets the visible item whose retained descendants keep their vertical position after layout.
  public prop AnchorKey string? { get -> getB(anchorKey) set -> setB(&anchorKey, value) }
  /// Adds an item to mount. Goo places it and keys it.
  public func Add(item VirtualItem) { bound().Add(item) }
}

internal func virtualHasFocus(n Node) bool {
  if n.Focused { return true }
  for i in 0 ... n.Children.Count { if virtualHasFocus(n.Children[i]) { return true } }
  return false
}

private func checkVirtualListArgs(count int32, renderItem Func[int32, Blob], axis LayoutAxis) {
  if count < 0 { throw ArgumentOutOfRangeException("count") }
  if Object.ReferenceEquals(renderItem, nil) { throw ArgumentNullException("renderItem") }
  if !Enum.IsDefined(axis) { throw ArgumentOutOfRangeException("axis") }
}

internal sealed class CoreSubTreeVirtualListSource : VirtualSource {
  internal let Count int32
  internal let FixedExtent float64
  internal let RenderItem Func[int32, Blob]
  internal let Axis LayoutAxis
  internal let Offsets []?float64

  internal init(count int32, itemExtent float64, renderItem Func[int32, Blob], axis LayoutAxis) {
    if !Double.IsFinite(itemExtent) || itemExtent < 0.0 { throw ArgumentOutOfRangeException("itemExtent") }
    checkVirtualListArgs(count, renderItem, axis)
    Count = count
    FixedExtent = itemExtent
    RenderItem = renderItem
    Axis = axis
  }

  internal init(count int32, itemExtent Func[int32, float64], renderItem Func[int32, Blob], axis LayoutAxis) {
    if Object.ReferenceEquals(itemExtent, nil) { throw ArgumentNullException("itemExtent") }
    checkVirtualListArgs(count, renderItem, axis)
    Count = count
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
    if let existing = current as CoreSubTreeVirtualListState? {
      existing.Update(this)
      return existing
    }
    return CoreSubTreeVirtualListState(this)
  }
}

internal sealed class CoreSubTreeVirtualListState : VirtualState {
  private const Overscan int32 = 2
  private var active CoreSubTreeVirtualListSource
  private var cFirst int32 = -1
  private var cLast int32 = -1
  private var cCross float64 = -1.0
  private var pFirst int32 = -1
  private var pLast int32 = -1
  private var pCross float64 = -1.0
  private var cGap float64
  private var pGap float64
  private var dirty bool = true
  private let keys List[string] = List[string]()
  private var hasRowKeys bool
  private let foundRows Dictionary[string, int32] = Dictionary[string, int32]()
  private var searchedRows int32

  internal init(source CoreSubTreeVirtualListSource) { active = source }
  internal func Update(source CoreSubTreeVirtualListSource) {
    active = source
    keys.Clear()
    foundRows.Clear()
    searchedRows = 0
    dirty = true
  }

  private func gapOf(viewport VirtualViewport) float64 ->
    active.Axis == LayoutAxis.Vertical ? viewport.RowGap : viewport.ColumnGap

  private func position(index int32, gap float64) float64 ->
    (if let arr = active.Offsets { arr[index] } else { float64(index) * active.FixedExtent }) + float64(index) * gap

  private func findIndex(offsets []float64, gap float64, offset float64) int32 {
    var lo = 0
    var hi = active.Count
    while lo < hi {
      let mid = lo + ((hi - lo) >> 1)
      if offsets[mid + 1] + float64(mid + 1) * gap <= offset { lo = mid + 1 } else { hi = mid }
    }
    return Math.Clamp(lo, 0, active.Count - 1)
  }

  private func computeRange(
    viewport VirtualViewport, out first int32, out last int32, out cross float64, out gap float64) {
    gap = gapOf(viewport)
    let vert = active.Axis == LayoutAxis.Vertical
    let scroll = Math.Max(0.0, vert ? viewport.ScrollOffset.Y : viewport.ScrollOffset.X)
    let viewMain = Math.Max(0.0, vert ? viewport.Size.Height : viewport.Size.Width)
    cross = vert ? viewport.Size.Width : viewport.Size.Height
    if active.Count == 0 {
      first = 0
      last = -1
      return
    }
    // Rows without a size and a gap all sit at the start.
    let stride = active.FixedExtent + gap > 0.0 ? active.FixedExtent + gap : Double.PositiveInfinity
    let rawFirst = if let off = active.Offsets { findIndex(off, gap, scroll) }
      else { int32(Math.Floor(scroll / stride)) }
    let rawLast = if let off = active.Offsets { findIndex(off, gap, scroll + viewMain) }
      else { int32(Math.Ceiling((scroll + viewMain) / stride)) }
    first = Math.Clamp(rawFirst - Overscan, 0, active.Count - 1)
    last = Math.Clamp(rawLast + Overscan, 0, active.Count - 1)
  }

  public override func NeedsRealize(viewport VirtualViewport) bool {
    if dirty { return true }
    computeRange(viewport, out var first, out var last, out var cross, out var gap)
    return first != cFirst || last != cLast || cross != cCross || gap != cGap
  }

  public override func Realize(viewport VirtualViewport, output VirtualOutput) {
    computeRange(viewport, out pFirst, out pLast, out pCross, out pGap)
    keys.Clear()
    hasRowKeys = false
    let vert = active.Axis == LayoutAxis.Vertical
    let off = active.Offsets
    let totalMain = active.Count == 0 ? 0.0 : position(active.Count, pGap) - pGap
    output.ItemCount = active.Count
    output.ContentSize = vert ? LayoutSize(pCross, totalMain) : LayoutSize(totalMain, pCross)
    if pLast < pFirst { return }
    let crossOpt float64? = pCross > 0.0 ? pCross : nil
    for i in pFirst ... (pLast + 1) {
      let pos = position(i, pGap)
      let ext = if let arr = off { arr[i + 1] - arr[i] } else { active.FixedExtent }
      let blob = active.RenderItem(i)
      if blob?.Key != nil { hasRowKeys = true }
      let key = blob?.Key ?? i.ToString()
      keys.Add(key)
      output.Add(vert
        ? VirtualItem(key, i, 0.0, pos, blob, crossOpt, ext)
        : VirtualItem(key, i, pos, 0.0, blob, ext, crossOpt))
    }
  }

  private func indexOf(key string) int32 {
    let mounted = keys.IndexOf(key)
    if mounted >= 0 { return pFirst + mounted }
    if Int32.TryParse(key, out var idx) && idx >= 0 && idx < active.Count
      && (!hasRowKeys || active.RenderItem(idx)?.Key == nil) { return idx }
    // The key of a row that is not mounted is only known after its render, so each row renders once for this search.
    while !foundRows.ContainsKey(key) && searchedRows < active.Count {
      if let found = active.RenderItem(searchedRows)?.Key { foundRows.TryAdd(found, searchedRows) }
      searchedRows++
    }
    return foundRows.TryGetValue(key, out var row) ? row : -1
  }

  public override func OffsetOf(viewport VirtualViewport, key string) Point? {
    let idx = indexOf(key)
    if idx < 0 { return nil }
    let pos = position(idx, gapOf(viewport))
    return active.Axis == LayoutAxis.Vertical ? Point{ X: 0.0, Y: pos } : Point{ X: pos, Y: 0.0 }
  }

  public override func Commit() {
    cFirst = pFirst
    cLast = pLast
    cCross = pCross
    cGap = pGap
    dirty = false
  }
}
