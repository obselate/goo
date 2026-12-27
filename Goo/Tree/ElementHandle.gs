package Goo

import System
import System.Collections.Generic

/// Holds the scroll calls of an unmounted handle.
internal class WaitingScroll {
  internal var X float64?
  internal var Y float64?
  internal var Dx float64
  internal var Dy float64
  internal var Jump bool
  internal var Item (() -> bool)?
  internal var IntoView bool
}

/// Represents a consumer-owned handle for one mounted element.
/// A tree update can move the handle to another element, but cannot attach it to two live elements.
/// A Cell that reads a property in Build rebuilds when that property changes.
public class ElementHandle {
  private var node Node?
  private var window Window?
  private var selectionStart int32
  private var selectionEnd int32
  private var selectionPending bool
  private var focusPending bool
  private var scrollFrames int32
  private var waitingScroll WaitingScroll?
  internal var AccessibilityAttachments List[AccessibilityAttachmentCell]?
  internal var metricState ElementMetricSubscription?
  internal var AttachedAt int64

  /// Initializes an unmounted element handle.
  public init() { }

  /// Reports whether this handle is attached to an element.
  public prop IsMounted bool {
    get -> follow(mountedNode() != nil, s -> s.IsMounted ??= s.Followed[bool]())
  }
  /// Reports whether this mounted element directly owns keyboard focus.
  public prop IsFocused bool {
    get -> follow(mountedNode(true)?.Focused ?? false, s -> s.IsFocused ??= s.Followed[bool]())
  }
  /// Reports whether this mounted element resolves FocusStyle through direct focus or projection.
  public prop IsFocusVisible bool {
    get -> follow(mountedNode(true)?.FocusVisible ?? false, s -> s.IsFocusVisible ??= s.Followed[bool]())
  }

  private func follow[T any](value T, read Func[ElementMetricSubscription, WindowDependency[T]]) T {
    if let reader = StateDependency.Reader() {
      read(metricState ??= ElementMetricSubscription()).Read(reader, value)
      MetricSubscriptions.Watch(this)
    }
    return value
  }

  private func run(f Func[Window, Node, bool], flush bool = false) bool ->
    if let n = mountedNode(flush), let o = window { f(o, n) } else { false }

  private func rectOrEmpty(f Func[Node, ElementRect]) ElementRect ->
    if let n = mountedNode(true) { f(n) } else { ElementRect{} }

  private func scrollEnd(horizontal bool) bool {
    guard let n = mountedNode(true) else { return true }
    let r = scrollRange(n)
    return if horizontal { atScrollEnd(float64(n.ScrollX), r.X, window?.RenderScale.X ?? 1.0F) }
      else { atScrollEnd(float64(n.ScrollY), r.Y, window?.RenderScale.Y ?? 1.0F) }
  }

  /// Sets the descendant that also resolves FocusStyle while this owner has visible focus.
  /// An unmounted target is retained for remounting. The next rebuild restores Blob.FocusTarget.
  /// @param target The descendant handle, or nil to clear projection.
  /// @returns False when this owner is unmounted.
  public func SetFocusTarget(target ElementHandle?) bool ->
    run((o, n) -> o.SetElementFocusTarget(n, target))

  /// Gets the transformed border box in window logical coordinates.
  /// An unmounted handle returns an empty rectangle.
  public prop BorderBox ElementRect {
    get -> follow(rectOrEmpty(n -> ElementHandles.BorderBox(n)), s -> s.BorderBox ??= s.Followed[ElementRect]())
  }
  /// Gets the transformed pre-snapping layout box in window logical coordinates.
  /// Pure-move transforms use their drawn, device-pixel-snapped translation.
  /// Use it to position popups that must share this element's device-pixel phase.
  /// An unmounted handle returns an empty rectangle.
  public prop RawBorderBox ElementRect {
    get -> follow(rectOrEmpty(n -> ElementHandles.RawBorderBox(n)), s -> s.RawBorderBox ??= s.Followed[ElementRect]())
  }
  /// Gets the transformed content box in window logical coordinates.
  /// An unmounted handle returns an empty rectangle.
  public prop ContentBox ElementRect {
    get -> follow(rectOrEmpty(n -> ElementHandles.ContentBox(n)), s -> s.ContentBox ??= s.Followed[ElementRect]())
  }
  /// Gets the current logical scroll offset.
  /// An unmounted handle returns the origin.
  public prop ScrollOffset Point {
    get {
      let value = if let n = mountedNode(true) { Point{ X: float64(n.ScrollX), Y: float64(n.ScrollY) } } else { Point{} }
      return follow(value, s -> s.ScrollOffset ??= s.Followed[Point]())
    }
  }
  /// Gets the maximum legal logical scroll offset.
  /// An unmounted handle returns the origin.
  public prop ScrollRange Point {
    get {
      let value = if let n = mountedNode(true) { scrollRange(n) } else { Point{} }
      return follow(value, s -> s.ScrollRange ??= s.Followed[Point]())
    }
  }
  /// Reports whether the horizontal offset is within one device pixel of the range end.
  public prop IsAtEndX bool { get -> follow(scrollEnd(true), s -> s.IsAtEndX ??= s.Followed[bool]()) }
  /// Reports whether the vertical offset is within one device pixel of the range end.
  public prop IsAtEndY bool { get -> follow(scrollEnd(false), s -> s.IsAtEndY ??= s.Followed[bool]()) }

  /// Occurs when the geometry or scroll state of this element changes, first after the layout that follows a mount.
  /// Callbacks run on the window UI thread after reconciliation and layout, and do not rebuild a Cell.
  public event MetricsChanged Action[ElementMetrics] {
    add { MetricSubscriptions.AddElement(this, value) }
    remove { MetricSubscriptions.RemoveElement(this, value) }
  }

  /// Moves keyboard focus to this focusable element.
  /// An unmounted handle retains one request until its next mount and layout.
  /// @returns True when stored or applied, false when mounted without an owner window or on an element that cannot receive focus.
  public func Focus() bool {
    focusPending = false
    if let n = mountedNode() { return window?.FocusElement(n) == true }
    focusPending = true
    return true
  }

  /// Focuses this text control and selects UTF-16 offsets [start, end).
  /// The selection grows to whole characters. It starts and ends with the text.
  /// An unmounted handle retains one request until its next mount and layout.
  /// @param start The selection anchor offset.
  /// @param end The active selection offset.
  /// @returns True when stored or applied, false for an ineligible control.
  public func SelectText(start int32, end int32) bool {
    focusPending = false
    selectionPending = false
    if let n = mountedNode(), let o = window { return o.SelectElementText(n, start, end) }
    selectionStart = start
    selectionEnd = end
    selectionPending = true
    return true
  }

  /// Cancels recognizer sessions owned by this element without replaying pending input.
  /// @returns True when at least one session was canceled.
  public func CancelGestures() bool -> run((o, n) -> o.CancelElementGestures(n))

  /// Opens a nested focus scope on this mounted, visible, enabled element.
  /// @param options Modal blocking, initial focus, and restoration policy.
  /// @returns A scope to dispose when the overlay closes; removal also closes it automatically.
  public func FocusScope(options FocusScopeOptions? = nil) FocusScope {
    guard let n = mountedNode(), let o = window else {
      throw InvalidOperationException("A focus scope requires a mounted element")
    }
    return o.BeginFocusScope(n, options ?? FocusScopeOptions())
  }

  /// Removes keyboard focus when this element owns it.
  /// @returns False when the handle is unmounted or does not own focus.
  public func Blur() bool {
    focusPending = false
    return run((o, n) -> o.BlurElement(n))
  }

  /// Clicks this element, as Enter and Space do on a focused element with OnClick.
  /// @returns False when the element is unmounted, cannot take input, or has no OnClick.
  public func Activate() bool -> run((o, n) -> o.ActivateElement(n))

  private func scrollAbs(x float64?, y float64?, jump bool) bool {
    if let v = x && !Single.IsFinite(float32(v)) { throw ArgumentOutOfRangeException("x") }
    if let v = y && !Single.IsFinite(float32(v)) { throw ArgumentOutOfRangeException("y") }
    if mountedNode() == nil { return waitScroll(x, y, jump) }
    return run((o, n) -> jump
      ? o.JumpElementTo(n, x ?? float64(n.ScrollX), y ?? float64(n.ScrollY))
      : o.ScrollElementTo(n, x ?? float64(n.ScrollX), y ?? float64(n.ScrollY)))
  }

  private func waitScroll(x float64?, y float64?, jump bool) bool {
    let calls = waitingScroll ??= WaitingScroll()
    calls.Item = nil
    calls.Jump = jump
    if x != nil {
      calls.X = x
      calls.Dx = 0.0
    }
    if y != nil {
      calls.Y = y
      calls.Dy = 0.0
    }
    return true
  }

  private func waitItem(item () -> bool) bool {
    waitingScroll = WaitingScroll{ Item: item, IntoView: waitingScroll?.IntoView == true }
    return true
  }

  private func runWaitingScroll() {
    guard let calls = waitingScroll else { return }
    waitingScroll = nil
    if calls.X != nil || calls.Y != nil { let _ = scrollAbs(calls.X, calls.Y, calls.Jump) }
    calls.Item?.Invoke()
    if calls.Dx != 0.0 || calls.Dy != 0.0 { let _ = ScrollBy(calls.Dx, calls.Dy) }
    if calls.IntoView { let _ = ScrollIntoView() }
  }

  /// Sets this element's logical scroll target, clamped to the scroll range. A nil axis keeps its current offset.
  /// An unmounted handle keeps its scroll calls until its next mount and layout.
  /// @param x The finite horizontal target, or nil to keep the offset.
  /// @param y The finite vertical target, or nil to keep the offset.
  /// @returns True when stored or applied, false when the element is not scrollable.
  public func ScrollTo(x float64? = nil, y float64? = nil) bool -> scrollAbs(x, y, false)

  /// Offsets this element's logical scroll target by finite deltas.
  /// An unmounted handle keeps its scroll calls until its next mount and layout.
  /// @param dx The finite horizontal delta in logical units.
  /// @param dy The finite vertical delta in logical units.
  /// @returns True when stored or applied, false when the element is not scrollable.
  public func ScrollBy(dx float64 = 0.0, dy float64 = 0.0) bool {
    if !Double.IsFinite(dx) { throw ArgumentOutOfRangeException("dx") }
    if !Double.IsFinite(dy) { throw ArgumentOutOfRangeException("dy") }
    if mountedNode() == nil {
      let calls = waitingScroll ??= WaitingScroll()
      calls.Dx += dx
      calls.Dy += dy
      return true
    }
    return run((o, n) -> o.ScrollElementBy(n, dx, dy))
  }

  /// Immediately sets this element's logical scroll offset, clamped to the scroll range. A nil axis keeps its offset.
  /// An unmounted handle keeps its scroll calls until its next mount and layout.
  /// @param x The finite horizontal offset, or nil to keep the offset.
  /// @param y The finite vertical offset, or nil to keep the offset.
  /// @returns True when stored or applied, false when the element is not scrollable.
  public func JumpTo(x float64? = nil, y float64? = nil) bool -> scrollAbs(x, y, true)

  /// Animates this element to the range end on both scrollable axes.
  /// An unmounted handle keeps its scroll calls until its next mount and layout.
  /// @returns True when stored or applied, false when the element is not scrollable.
  public func ScrollToEnd() bool {
    guard let n = mountedNode(true), let o = window else {
      return waitScroll(float64(Single.MaxValue), float64(Single.MaxValue), false)
    }
    let m = scrollRange(n)
    return o.ScrollElementTo(n, m.X, m.Y)
  }

  private func checkVirtualArgs(key string, alignment ScrollAlignment) {
    ArgumentNullException.ThrowIfNull(key)
    if alignment < ScrollAlignment.Start || alignment > ScrollAlignment.Nearest { throw ArgumentOutOfRangeException("alignment") }
  }

  private func scrollVirtual(key string, align ScrollAlignment, anchor Point?, settle bool, allowPending bool) bool {
    guard let n = mountedNode(), let o = window, let s = Virtualization.State(n) else { return false }
    s.CancelScroll()
    if let target = s.ScrollOffsetForKey(n, key, align, anchor) {
      if !o.JumpElementTo(n, target.X, target.Y) { return false }
      if settle { s.RequestScroll(key, align, anchor, target) }
      return true
    }
    if !allowPending { return false }
    s.RequestPendingScroll(key, align, settle, Point{ X: float64(n.ScrollX), Y: float64(n.ScrollY) })
    scrollFrames = 0
    o.QueueElementRequest(this)
    return true
  }

  /// Scrolls to an item and optionally corrects alignment while rows are measured.
  /// Unknown keys are held for at most three frames. A later scroll, user scroll or unmount cancels them.
  /// An unmounted handle keeps its scroll calls until its next mount and layout.
  /// @param key The stable item key.
  /// @param alignment The item's alignment in the viewport.
  /// @param settle Whether to correct the offset after measurement.
  /// @returns True when applied or stored, false for a nonvirtual element.
  public func ScrollToItem(key string, alignment ScrollAlignment = ScrollAlignment.Start,
    settle bool = true) bool {
    checkVirtualArgs(key, alignment)
    return mountedNode() == nil
      ? waitItem(() -> ScrollToItem(key, alignment, settle)) : scrollVirtual(key, alignment, nil, settle, true)
  }

  /// Returns a clamped item target for ScrollTo or a consumer animation.
  /// @param key The stable item key.
  /// @param alignment The item's alignment in the viewport.
  /// @returns The current measured or estimated target, or nil when unavailable.
  public func ScrollOffsetOf(key string, alignment ScrollAlignment = ScrollAlignment.Start) Point? {
    checkVirtualArgs(key, alignment)
    return if let n = mountedNode(true), let s = Virtualization.State(n) {
      s.ScrollOffsetForKey(n, key, alignment)
    } else { nil }
  }

  /// Gets the first visible virtual item's key and signed position inside the viewport.
  public prop VisibleAnchor VirtualScrollAnchor? {
    get {
      let value = if let n = mountedNode(true), let v = Virtualization.State(n) { v.VisibleAnchor(n) } else { nil }
      return follow(value, s -> s.VisibleAnchor ??= s.Followed[VirtualScrollAnchor?]())
    }
  }
  /// Gets whether a virtual item request is still being corrected after layout.
  public prop IsScrollSettling bool {
    get {
      let value = if let n = mountedNode() { Virtualization.State(n)?.IsScrollSettling ?? false } else { false }
      return follow(value, s -> s.IsScrollSettling ??= s.Followed[bool]())
    }
  }

  /// Restores a saved virtual item position and corrects it while visible rows are measured.
  /// @param anchor The saved item key and signed viewport position.
  /// @param settle Whether to correct the offset after measurement.
  /// An unmounted handle keeps its scroll calls until its next mount and layout.
  /// @returns True when applied or stored, false when the collection or key is unavailable.
  public func RestoreAnchor(anchor VirtualScrollAnchor, settle bool = true) bool {
    if !anchor.HasKey { throw ArgumentException("The anchor has no item key", "anchor") }
    if !Double.IsFinite(anchor.Offset.X) || !Double.IsFinite(anchor.Offset.Y) {
      throw ArgumentOutOfRangeException("anchor")
    }
    return mountedNode() == nil
      ? waitItem(() -> RestoreAnchor(anchor, settle))
      : scrollVirtual(anchor.Key, ScrollAlignment.Start, anchor.Offset, settle, false)
  }

  /// Scrolls each scrollable ancestor enough to reveal this element.
  /// An unmounted handle keeps its scroll calls until its next mount and layout.
  public func ScrollIntoView() bool {
    if mountedNode() != nil { return run((o, n) -> o.ScrollElementIntoView(n)) }
    (waitingScroll ??= WaitingScroll()).IntoView = true
    return true
  }

  /// Sets the native IME caret/input rectangle in window logical coordinates.
  /// @returns False when the element is ineligible or native text input is unavailable.
  public func SetTextInputArea(area ElementRect) bool {
    validateTextInputArea(area)
    return run((o, n) -> o.SetTextInputArea(n, area))
  }

  /// Gets the retained text position nearest to a point, or nil when unavailable.
  /// @param point The point to hit-test.
  /// @param space The coordinate space of point.
  /// @returns The nearest text position, or nil when unavailable.
  public func GetTextPositionAt(point Point, space TextCoordinateSpace = TextCoordinateSpace.Window) TextPosition? ->
    if let n = mountedNode(true) && TextGeometryQueries.PositionAt(n, point, space, out var pos) { pos } else { nil }

  /// Gets the retained caret rectangle for a source UTF-16 text position, or nil when unavailable.
  /// @param position The UTF-16 text position.
  /// @param space The coordinate space for the returned rectangle.
  /// @returns The caret rectangle, or nil when unavailable.
  public func GetTextCaretRect(position TextPosition, space TextCoordinateSpace = TextCoordinateSpace.Window) ElementRect? ->
    if let n = mountedNode(true) && TextGeometryQueries.CaretRect(n, position, space, out var r) { r } else { nil }

  internal func TryCopyTextRangeRects(textRange TextRange, destination Span[ElementRect],
    out required int32, space TextCoordinateSpace = TextCoordinateSpace.Window) bool {
    required = 0
    guard let n = mountedNode(true) else { return false }
    return TextGeometryQueries.CopyRangeRects(n, textRange, space, destination, out required) && destination.Length >= required
  }

  /// Returns the retained rectangles for a source UTF-16 range, or an empty list when unavailable.
  /// @param textRange The UTF-16 source range.
  /// @param space The coordinate space for the returned rectangles.
  /// @returns The rectangles covering the range.
  public func GetTextRangeRects(textRange TextRange, space TextCoordinateSpace = TextCoordinateSpace.Window) IReadOnlyList[ElementRect] {
    guard let n = mountedNode(true) else { return Array.Empty[ElementRect]() }
    if !TextGeometryQueries.CopyRangeRects(n, textRange, space, Span[ElementRect].Empty, out var req) || req <= 0 {
      return Array.Empty[ElementRect]()
    }
    let result = [req]ElementRect
    return TextGeometryQueries.CopyRangeRects(n, textRange, space, result.AsSpan(), out _)
      ? result : Array.Empty[ElementRect]()
  }

  private func invalidateAttachments() {
    if let list = AccessibilityAttachments {
      for item in list { item.Invalidate() }
    }
  }

  internal func Attach(n Node, owner Window?) {
    if let current = node && current != n {
      throw InvalidOperationException("An ElementHandle can be attached to only one element")
    }
    if node != n { AttachedAt = owner?.MetricFlushes ?? 0 }
    node = n
    window = owner
    if focusPending || selectionPending || waitingScroll != nil { owner?.QueueElementRequest(this) }
    invalidateAttachments()
  }

  internal func Detach(n Node) {
    if node != n { return }
    focusPending = false
    selectionPending = false
    waitingScroll = nil
    Virtualization.State(n)?.CancelScroll()
    node = nil
    window = nil
    invalidateAttachments()
  }

  internal func AttachedNode() Node? -> node
  internal func AttachedWindow() Window? -> window

  internal func FlushRequests(owner Window) bool {
    guard let n = AttachedNodeFor(owner) else { return false }
    if focusPending {
      focusPending = false
      owner.FocusElement(n)
    }
    if selectionPending {
      selectionPending = false
      owner.SelectElementText(n, selectionStart, selectionEnd)
    }
    runWaitingScroll()
    guard let s = Virtualization.State(n) && s.IsWaitingForKey else { return false }
    scrollFrames++
    if scrollFrames >= 3 {
      s.CancelScroll()
      return false
    }
    return true
  }

  internal func AttachedNodeFor(owner Window) Node? ->
    if let cur = node && window == owner && !cur.Retired && ElementHandles.Owns(cur, this) { cur }
    else { nil }

  private func mountedNode(flush bool = false) Node? {
    if let owner = window {
      owner.RequireElementHandleThread("ElementHandle")
      if flush { owner.FlushDeferredVirtualization() }
    }
    if let current = node {
      if !current.Retired && ElementHandles.Owns(current, this) { return current }
      node = nil
      window = nil
    }
    return nil
  }

  private func validateTextInputArea(a ElementRect) {
    let l = Math.Floor(a.X)
    let t = Math.Floor(a.Y)
    let r = Math.Ceiling(a.X + a.Width)
    let b = Math.Ceiling(a.Y + a.Height)
    let lo = float64(Int32.MinValue)
    let hi = float64(Int32.MaxValue)
    if !Double.IsFinite(a.X) || !Double.IsFinite(a.Y) || !Double.IsFinite(a.Width)
      || !Double.IsFinite(a.Height) || a.Width < 0.0 || a.Height < 0.0 || !Double.IsFinite(r)
      || !Double.IsFinite(b) || l < lo || t < lo || r > hi || b > hi || (r - l) > hi
      || (b - t) > hi { throw ArgumentOutOfRangeException("area") }
  }
}

/// Describes one stable mounted-element geometry snapshot.
public struct ElementMetrics : IEquatable[ElementMetrics] {
  private var isAtEndX bool
  private var isAtEndY bool

  /// Reports whether the element is mounted.
  public prop IsMounted bool { get; init }
  /// Gets the transformed border box in window logical coordinates.
  public prop BorderBox ElementRect { get; init }
  /// Gets the transformed pre-snapping layout box in window logical coordinates.
  /// Pure-move transforms use their drawn, device-pixel-snapped translation.
  /// Use it to position popups that must share this element's device-pixel phase.
  public prop RawBorderBox ElementRect { get; init }
  /// Gets the transformed content box in window logical coordinates.
  public prop ContentBox ElementRect { get; init }
  /// Gets the current logical scroll offset.
  public prop ScrollOffset Point { get; init }
  /// Gets the maximum legal logical scroll offset.
  public prop ScrollRange Point { get; init }
  /// Reports whether the horizontal offset is within one device pixel of the range end.
  public prop IsAtEndX bool { get -> ScrollRange.X == 0.0 || isAtEndX init -> isAtEndX = value }
  /// Reports whether the vertical offset is within one device pixel of the range end.
  public prop IsAtEndY bool { get -> ScrollRange.Y == 0.0 || isAtEndY init -> isAtEndY = value }

  /// Reports whether these metrics equal another snapshot.
  public func Equals(other ElementMetrics) bool ->
    IsMounted == other.IsMounted && BorderBox == other.BorderBox && ContentBox == other.ContentBox
      && ScrollOffset == other.ScrollOffset && ScrollRange == other.ScrollRange
      && RawBorderBox == other.RawBorderBox && IsAtEndX == other.IsAtEndX && IsAtEndY == other.IsAtEndY

  /// Reports whether these metrics equal another object.
  public override func Equals(obj object?) bool ->
    if obj is ElementMetrics other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 ->
    HashCode.Combine(IsMounted, BorderBox, ContentBox, ScrollOffset, ScrollRange, RawBorderBox,
      IsAtEndX, IsAtEndY)
}

/// Reports whether two element metric snapshots are equal.
public func (left ElementMetrics) operator == (right ElementMetrics) bool -> left.Equals(right)

/// Reports whether two element metric snapshots differ.
public func (left ElementMetrics) operator != (right ElementMetrics) bool -> !left.Equals(right)

/// Specifies the coordinate space used by mounted text geometry queries.
public enum TextCoordinateSpace {
  Element;
  Content;
  Window;
}

/// Represents an axis-aligned rectangle in the requested logical coordinate space.
public data struct ElementRect {
  private var x float64
  private var y float64
  private var width float64
  private var height float64

  /// Initializes an empty rectangle.
  public init() { }

  /// Initializes a rectangle with explicit coordinates and dimensions.
  /// @param x The horizontal origin.
  /// @param y The vertical origin.
  /// @param width The rectangle width.
  /// @param height The rectangle height.
  public init(x float64, y float64, width float64, height float64) {
    this.x = x
    this.y = y
    this.width = width
    this.height = height
  }

  /// Gets the horizontal origin.
  public prop X float64 { get -> x init -> x = value }
  /// Gets the vertical origin.
  public prop Y float64 { get -> y init -> y = value }
  /// Gets the width.
  public prop Width float64 { get -> width init -> width = value }
  /// Gets the height.
  public prop Height float64 { get -> height init -> height = value }
  /// Gets the horizontal end coordinate.
  public prop Right float64 { get -> x + width }
  /// Gets the vertical end coordinate.
  public prop Bottom float64 { get -> y + height }

  /// Reports whether a point lies inside this rectangle's half-open bounds.
  /// @param point The point to test in the same coordinate space.
  /// @returns True when Width and Height are positive and the point lies within [X, Right) by [Y, Bottom).
  public func Contains(point Point) bool ->
    width > 0.0 && height > 0.0 && point.X >= x && point.X < x + width
      && point.Y >= y && point.Y < y + height
}

internal class ElementHandles {
  shared {
    private func detachNode(n Node, h ElementHandle, owner Window?) {
      MetricSubscriptions.DetachElement(h, owner ?? h.AttachedWindow())
      n.AttachedHandle = nil
      h.Detach(n)
      n.HasElementHandle = false
    }

    internal func Bind(n Node, handle ElementHandle?, owner Window?) {
      let current = n.AttachedHandle
      if current == handle {
        if let same = handle {
          let unchanged = same.AttachedNode() == n && same.AttachedWindow() == owner
          same.Attach(n, owner)
          if !unchanged { MetricSubscriptions.AttachElement(same, owner) }
        }
        return
      }
      if let next = handle {
        next.Attach(n, owner)
        MetricSubscriptions.AttachElement(next, owner)
      }
      if let prior = current { detachNode(n, prior, owner) }
      if let next = handle {
        n.AttachedHandle = next
        n.HasElementHandle = true
        if n.Kind == NodeKind.Entry || n.Kind == NodeKind.Editor { TextGeometryQueries.Prepare(n) }
      }
    }

    internal func Detach(n Node) ElementHandle? {
      guard let value = n.AttachedHandle else {
        n.HasElementHandle = false
        return nil
      }
      detachNode(n, value, nil)
      return value
    }

    internal func Owns(n Node, handle ElementHandle) bool -> n.AttachedHandle == handle
    internal func Current(n Node) ElementHandle? -> n.AttachedHandle
    private func toRect(b TransformBounds) ElementRect ->
      ElementRect(float64(b.X), float64(b.Y), float64(b.W), float64(b.H))
    internal func RawBorderBox(n Node) ElementRect -> toRect(TransformGeometry.RawBoundsToWindow(n))
    internal func BorderBox(n Node) ElementRect -> toRect(TransformGeometry.BoundsToWindow(n))

    internal func ContentBox(n Node) ElementRect {
      let (l, t, w, h) = (BoxGeometry.ContentLeft(n), BoxGeometry.ContentTop(n), BoxGeometry.ContentWidth(n), BoxGeometry.ContentHeight(n))
      return tryNodeWindowBounds(n, l, t, w, h, out var b)
        ? b : ElementRect(float64(l), float64(t), float64(w), float64(h))
    }
  }
}

internal func tryNodeWindowBounds(n Node, x float32, y float32, w float32, h float32,
  out rect ElementRect) bool {
  let (p0, p1) = (TransformGeometry.NodeToWindow(n, x, y), TransformGeometry.NodeToWindow(n, x + w, y))
  let (p2, p3) = (TransformGeometry.NodeToWindow(n, x, y + h), TransformGeometry.NodeToWindow(n, x + w, y + h))
  if !p0.Valid || !p1.Valid || !p2.Valid || !p3.Valid {
    rect = ElementRect{}
    return false
  }
  let (l, t) = (TransformGeometry.min4(p0.X, p1.X, p2.X, p3.X), TransformGeometry.min4(p0.Y, p1.Y, p2.Y, p3.Y))
  let (r, b) = (TransformGeometry.max4(p0.X, p1.X, p2.X, p3.X), TransformGeometry.max4(p0.Y, p1.Y, p2.Y, p3.Y))
  rect = ElementRect(float64(l), float64(t), float64(r - l), float64(b - t))
  return true
}
