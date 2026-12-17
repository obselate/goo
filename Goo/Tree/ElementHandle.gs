package Goo

import System
import System.Collections.Generic

/// Represents a consumer-owned handle for one mounted element.
/// A tree update can move the handle to another element, but cannot attach it to two live elements.
public class ElementHandle {
  private var node Node?
  private var window Window?
  private var selectionStart int32
  private var selectionEnd int32
  private var selectionPending bool
  private var focusPending bool
  private var scrollFrames int32
  internal var AccessibilityAttachments List[AccessibilityAttachmentCell]?
  internal var metricState ElementMetricSubscription?

  /// Initializes an unmounted element handle.
  public init() { }

  /// Reports whether this handle is attached to an element.
  public prop IsMounted bool { get -> mountedNode() != nil }

  /// Reports whether this mounted element directly owns keyboard focus.
  public prop IsFocused bool { get -> mountedNode(true)?.Focused ?? false }

  /// Reports whether this mounted element resolves FocusStyle through direct focus or projection.
  public prop IsFocusVisible bool { get -> mountedNode(true)?.FocusVisible ?? false }

  /// Sets the descendant that also resolves FocusStyle while this owner has visible focus.
  /// An unmounted target is retained for remounting. The next rebuild restores Blob.FocusTarget.
  /// @param target The descendant handle, or nil to clear projection.
  /// @returns False when this owner is unmounted.
  public func SetFocusTarget(target ElementHandle?) bool {
    guard let n = mountedNode(), let owner = window else { return false }
    return owner.SetElementFocusTarget(n, target)
  }

  /// Gets the transformed border box in window logical coordinates.
  /// An unmounted handle returns an empty rectangle.
  public prop BorderBox ElementRect {
    get -> if let n = mountedNode(true) { ElementHandles.BorderBox(n) } else { ElementRect{} }
  }

  /// Gets the transformed pre-snapping layout box in window logical coordinates.
  /// Pure-move transforms use their drawn, device-pixel-snapped translation.
  /// Use it to position popups that must share this element's device-pixel phase.
  /// An unmounted handle returns an empty rectangle.
  public prop RawBorderBox ElementRect {
    get -> if let n = mountedNode(true) { ElementHandles.RawBorderBox(n) } else { ElementRect{} }
  }

  /// Gets the transformed content box in window logical coordinates.
  /// An unmounted handle returns an empty rectangle.
  public prop ContentBox ElementRect {
    get -> if let n = mountedNode(true) { ElementHandles.ContentBox(n) } else { ElementRect{} }
  }

  /// Gets the current logical scroll offset.
  /// An unmounted handle returns the origin.
  public prop ScrollOffset Point {
    get -> if let n = mountedNode(true) { Point{ X: float64(n.ScrollX), Y: float64(n.ScrollY) } } else { Point{} }
  }

  /// Gets the maximum legal logical scroll offset.
  /// An unmounted handle returns the origin.
  public prop ScrollRange Point {
    get -> if let n = mountedNode(true) { scrollRange(n) } else { Point{} }
  }

  /// Reports whether the horizontal offset is within one device pixel of the range end.
  public prop IsAtEndX bool {
    get -> if let n = mountedNode(true) { atScrollEnd(float64(n.ScrollX), scrollRange(n).X, window?.RenderScale.X ?? 1.0F) } else { true }
  }

  /// Reports whether the vertical offset is within one device pixel of the range end.
  public prop IsAtEndY bool {
    get -> if let n = mountedNode(true) { atScrollEnd(float64(n.ScrollY), scrollRange(n).Y, window?.RenderScale.Y ?? 1.0F) } else { true }
  }

  /// Occurs after this mounted element reaches a new stable geometry or scroll state.
  /// Callbacks run on the window UI thread after reconciliation and layout.
  public event MetricsChanged Action[ElementMetrics] {
    add { MetricSubscriptions.AddElement(this, value) }
    remove { MetricSubscriptions.RemoveElement(this, value) }
  }

  /// Moves keyboard focus to this focusable element.
  /// An unmounted handle retains one request until its next mount and layout.
  /// @returns True when stored or applied, false when mounted without an owner window or on an element that cannot receive focus.
  public func Focus() bool {
    focusPending = false
    if let n = mountedNode() {
      guard let owner = window else { return false }
      return owner.FocusElement(n)
    }
    focusPending = true
    return true
  }

  /// Focuses this text control and selects UTF-16 offsets [start, end).
  /// An unmounted handle retains one request until its next mount and layout.
  /// @param start The selection anchor offset.
  /// @param end The active selection offset.
  /// @returns True when stored or applied, false for an ineligible control or invalid range.
  public func SelectText(start int32, end int32) bool {
    focusPending = false
    selectionPending = false
    if start < 0 || end < 0 { return false }
    guard let n = mountedNode(), let owner = window else {
      selectionStart = start
      selectionEnd = end
      selectionPending = true
      return true
    }
    return owner.SelectElementText(n, start, end)
  }

  /// Cancels recognizer sessions owned by this element without replaying pending input.
  /// @returns True when at least one session was canceled.
  public func CancelGestures() bool {
    guard let n = mountedNode(), let owner = window else { return false }
    return owner.CancelElementGestures(n)
  }

  /// Opens a nested focus scope on this mounted, visible, enabled, focusable element.
  /// @param options Modal blocking, initial focus, and restoration policy.
  /// @returns A scope to dispose when the overlay closes; removal also closes it automatically.
  public func FocusScope(options FocusScopeOptions? = nil) FocusScope {
    guard let n = mountedNode(), let owner = window else {
      throw InvalidOperationException("A focus scope requires a mounted element")
    }
    return owner.BeginFocusScope(n, options ?? FocusScopeOptions())
  }

  /// Removes keyboard focus when this element owns it.
  /// @returns False when the handle is unmounted or does not own focus.
  public func Blur() bool {
    focusPending = false
    guard let n = mountedNode(), let owner = window else { return false }
    return owner.BlurElement(n)
  }

  /// Invokes this eligible mounted button's click callback and rebuilds its owning cell.
  /// @returns False when unmounted, ineligible, or not a button with a click callback.
  public func Activate() bool {
    guard let n = mountedNode(), let owner = window else { return false }
    return owner.ActivateElement(n)
  }

  /// Sets this element's logical scroll target. A nil axis keeps its current offset.
  /// @param x The non-negative horizontal target, or nil to keep the offset.
  /// @param y The non-negative vertical target, or nil to keep the offset.
  /// @returns False when the handle is unmounted or the element is not scrollable.
  public func ScrollTo(x float64? = nil, y float64? = nil) bool {
    if let value = x && !validScrollOffset(value) { throw ArgumentOutOfRangeException("x") }
    if let value = y && !validScrollOffset(value) { throw ArgumentOutOfRangeException("y") }
    guard let n = mountedNode(), let owner = window else { return false }
    return owner.ScrollElementTo(n, x ?? float64(n.ScrollX), y ?? float64(n.ScrollY))
  }

  /// Offsets this element's logical scroll target by finite deltas.
  /// @param dx The finite horizontal delta in logical units.
  /// @param dy The finite vertical delta in logical units.
  /// @returns False when the handle is unmounted or the element is not scrollable.
  public func ScrollBy(dx float64 = 0.0, dy float64 = 0.0) bool {
    if !Double.IsFinite(dx) { throw ArgumentOutOfRangeException("dx") }
    if !Double.IsFinite(dy) { throw ArgumentOutOfRangeException("dy") }
    guard let n = mountedNode(), let owner = window else { return false }
    return owner.ScrollElementBy(n, dx, dy)
  }

  /// Immediately sets this element's logical scroll offset. A nil axis keeps its offset.
  /// @param x The non-negative horizontal offset, or nil to keep the offset.
  /// @param y The non-negative vertical offset, or nil to keep the offset.
  /// @returns False when the handle is unmounted or the element is not scrollable.
  public func JumpTo(x float64? = nil, y float64? = nil) bool {
    if let value = x && !validScrollOffset(value) { throw ArgumentOutOfRangeException("x") }
    if let value = y && !validScrollOffset(value) { throw ArgumentOutOfRangeException("y") }
    guard let n = mountedNode(), let owner = window else { return false }
    return owner.JumpElementTo(n, x ?? float64(n.ScrollX), y ?? float64(n.ScrollY))
  }

  /// Animates this element to the range end on both scrollable axes.
  /// @returns False when the handle is unmounted or the element is not scrollable.
  public func ScrollToEnd() bool {
    guard let n = mountedNode(true), let owner = window else { return false }
    let maximum = scrollRange(n)
    return owner.ScrollElementTo(n, maximum.X, maximum.Y)
  }

  /// Scrolls to an item and optionally corrects alignment while rows are measured.
  /// Unknown keys are held for at most three frames. A later scroll, user scroll or unmount cancels them.
  /// @param key The nonempty stable item key.
  /// @param alignment The item's alignment in the viewport.
  /// @param settle Whether to correct the offset after measurement.
  /// @returns True when applied or stored, false for an unmounted or nonvirtual element.
  public func ScrollToItem(key string, alignment ScrollAlignment = ScrollAlignment.Start, settle bool = true) bool {
    if String.IsNullOrEmpty(key) { throw ArgumentException("Virtual item keys must be nonempty", "key") }
    if alignment < ScrollAlignment.Start || alignment > ScrollAlignment.Nearest { throw ArgumentOutOfRangeException("alignment") }
    guard let n = mountedNode(), let owner = window, let state = Virtualization.State(n) else { return false }
    state.CancelScroll()
    if let target = state.ScrollOffsetForKey(n, key, alignment) {
      if !owner.JumpElementTo(n, target.X, target.Y) { return false }
      if settle { state.RequestScroll(key, alignment, nil, target) }
    } else {
      state.RequestPendingScroll(key, alignment, settle, Point{ X: float64(n.ScrollX), Y: float64(n.ScrollY) })
      scrollFrames = 0
      owner.QueueElementRequest(this)
    }
    return true
  }

  /// Returns a clamped item target for ScrollTo or a consumer animation.
  /// @param key The stable item key.
  /// @param alignment The item's alignment in the viewport.
  /// @returns The current measured or estimated target, or nil when unavailable.
  public func ScrollOffsetOf(key string, alignment ScrollAlignment = ScrollAlignment.Start) Point? {
    if String.IsNullOrEmpty(key) { throw ArgumentException("Virtual item keys must be nonempty", "key") }
    if alignment < ScrollAlignment.Start || alignment > ScrollAlignment.Nearest { throw ArgumentOutOfRangeException("alignment") }
    guard let n = mountedNode(true), let state = Virtualization.State(n) else { return nil }
    return state.ScrollOffsetForKey(n, key, alignment)
  }

  /// Gets the first visible virtual item's key and signed position inside the viewport.
  public prop VisibleAnchor VirtualScrollAnchor? {
    get -> if let n = mountedNode(true), let state = Virtualization.State(n) { state.VisibleAnchor(n) } else { nil }
  }

  /// Gets whether a virtual item request is still being corrected after layout.
  public prop IsScrollSettling bool {
    get -> if let n = mountedNode() { Virtualization.State(n)?.IsScrollSettling ?? false } else { false }
  }

  /// Restores a saved virtual item position and corrects it while visible rows are measured.
  /// @param anchor The saved item key and signed viewport position.
  /// @param settle Whether to correct the offset after measurement.
  /// @returns False when the handle, collection, or key is unavailable.
  public func RestoreAnchor(anchor VirtualScrollAnchor, settle bool = true) bool {
    if String.IsNullOrEmpty(anchor.Key) { throw ArgumentException("Virtual item keys must be nonempty", "anchor") }
    if !Double.IsFinite(anchor.Offset.X) || !Double.IsFinite(anchor.Offset.Y) { throw ArgumentOutOfRangeException("anchor") }
    guard let n = mountedNode(), let owner = window, let state = Virtualization.State(n) else { return false }
    state.CancelScroll()
    guard let target = state.ScrollOffsetForKey(n, anchor.Key, ScrollAlignment.Start, anchor.Offset) else { return false }
    if !owner.JumpElementTo(n, target.X, target.Y) { return false }
    if settle { state.RequestScroll(anchor.Key, ScrollAlignment.Start, anchor.Offset, target) }
    return true
  }

  /// Scrolls each scrollable ancestor enough to reveal this element.
  /// @returns False when the handle is unmounted.
  public func ScrollIntoView() bool {
    guard let n = mountedNode(), let owner = window else { return false }
    return owner.ScrollElementIntoView(n)
  }

  /// Sets the native IME caret/input rectangle in window logical coordinates.
  /// @returns False when the element is ineligible or native text input is unavailable.
  public func SetTextInputArea(area ElementRect) bool {
    validateTextInputArea(area)
    guard let n = mountedNode(), let owner = window else { return false }
    return owner.SetTextInputArea(n, area)
  }

  /// Gets the retained text position nearest to a point, or nil when unavailable.
  /// @param point The point to hit-test.
  /// @param space The coordinate space of point.
  /// @returns The nearest text position, or nil when unavailable.
  public func GetTextPositionAt(point Point, space TextCoordinateSpace = TextCoordinateSpace.Window) TextPosition? {
    guard let n = mountedNode(true) else { return nil }
    return TextGeometryQueries.PositionAt(n, point, space, out var position) ? position : nil
  }

  /// Gets the retained caret rectangle for a source UTF-16 text position, or nil when unavailable.
  /// @param position The UTF-16 text position.
  /// @param space The coordinate space for the returned rectangle.
  /// @returns The caret rectangle, or nil when unavailable.
  public func GetTextCaretRect(position TextPosition, space TextCoordinateSpace = TextCoordinateSpace.Window) ElementRect? {
    guard let n = mountedNode(true) else { return nil }
    return TextGeometryQueries.CaretRect(n, position, space, out var rect) ? rect : nil
  }

  internal func TryCopyTextRangeRects(textRange TextRange, destination Span[ElementRect],
    out required int32, space TextCoordinateSpace = TextCoordinateSpace.Window) bool {
    required = 0
    guard let n = mountedNode(true) else { return false }
    if !TextGeometryQueries.CopyRangeRects(n, textRange, space, destination, out required) { return false }
    return destination.Length >= required
  }

  /// Returns the retained rectangles for a source UTF-16 range, or an empty list when unavailable.
  /// @param textRange The UTF-16 source range.
  /// @param space The coordinate space for the returned rectangles.
  /// @returns The rectangles covering the range.
  public func GetTextRangeRects(textRange TextRange,
    space TextCoordinateSpace = TextCoordinateSpace.Window) IReadOnlyList[ElementRect] {
    guard let n = mountedNode(true) else { return Array.Empty[ElementRect]() }
    if !TextGeometryQueries.CopyRangeRects(n, textRange, space, Span[ElementRect].Empty, out var required) || required <= 0 {
      return Array.Empty[ElementRect]()
    }
    let result = [required]ElementRect
    if !TextGeometryQueries.CopyRangeRects(n, textRange, space, result.AsSpan(), out _) {
      return Array.Empty[ElementRect]()
    }
    return result
  }

  internal func Attach(n Node, owner Window?) {
    if let current = node && current != n {
      throw InvalidOperationException("An ElementHandle can be attached to only one element")
    }
    node = n
    window = owner
    if focusPending || selectionPending { owner?.QueueElementRequest(this) }
    if let attachments = AccessibilityAttachments {
      for attachment in attachments { attachment.Invalidate() }
    }
  }

  internal func Detach(n Node) {
    if node != n { return }
    focusPending = false
    selectionPending = false
    Virtualization.State(n)?.CancelScroll()
    node = nil
    window = nil
    if let attachments = AccessibilityAttachments {
      for attachment in attachments { attachment.Invalidate() }
    }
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
    guard let state = Virtualization.State(n) else { return false }
    if !state.IsWaitingForKey { return false }
    scrollFrames++
    if scrollFrames >= 3 {
      state.CancelScroll()
      return false
    }
    return true
  }

  internal func AttachedNodeFor(owner Window) Node? {
    if window != owner { return nil }
    if let current = node && !current.Retired && ElementHandles.Owns(current, this) { return current }
    return nil
  }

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

  private func validScrollOffset(value float64) bool ->
    Single.IsFinite(float32(value)) && value >= 0.0

  private func validateTextInputArea(area ElementRect) {
    if !Double.IsFinite(area.X) || !Double.IsFinite(area.Y)
      || !Double.IsFinite(area.Width) || !Double.IsFinite(area.Height)
      || area.Width < 0.0 || area.Height < 0.0 {
      throw ArgumentOutOfRangeException("area")
    }
    let left = Math.Floor(area.X)
    let top = Math.Floor(area.Y)
    let right = Math.Ceiling(area.X + area.Width)
    let bottom = Math.Ceiling(area.Y + area.Height)
    let width = right - left
    let height = bottom - top
    if !Double.IsFinite(right) || !Double.IsFinite(bottom)
      || left < float64(Int32.MinValue) || top < float64(Int32.MinValue)
      || right > float64(Int32.MaxValue) || bottom > float64(Int32.MaxValue)
      || width > float64(Int32.MaxValue) || height > float64(Int32.MaxValue) {
      throw ArgumentOutOfRangeException("area")
    }
  }
}

/// Describes one stable mounted-element geometry snapshot.
public struct ElementMetrics : IEquatable[ElementMetrics] {
  private var isMounted bool
  private var borderBox ElementRect
  private var contentBox ElementRect
  private var scrollOffset Point
  private var scrollRange Point
  private var rawBorderBox ElementRect
  private var isAtEndX bool
  private var isAtEndY bool

  /// Reports whether the element is mounted.
  public prop IsMounted bool { get -> isMounted init -> isMounted = value }
  /// Gets the transformed border box in window logical coordinates.
  public prop BorderBox ElementRect { get -> borderBox init -> borderBox = value }
  /// Gets the transformed pre-snapping layout box in window logical coordinates.
  /// Pure-move transforms use their drawn, device-pixel-snapped translation.
  /// Use it to position popups that must share this element's device-pixel phase.
  public prop RawBorderBox ElementRect { get -> rawBorderBox init -> rawBorderBox = value }
  /// Gets the transformed content box in window logical coordinates.
  public prop ContentBox ElementRect { get -> contentBox init -> contentBox = value }
  /// Gets the current logical scroll offset.
  public prop ScrollOffset Point { get -> scrollOffset init -> scrollOffset = value }
  /// Gets the maximum legal logical scroll offset.
  public prop ScrollRange Point { get -> scrollRange init -> scrollRange = value }
  /// Reports whether the horizontal offset is within one device pixel of the range end.
  public prop IsAtEndX bool { get -> scrollRange.X == 0.0 || isAtEndX; init -> isAtEndX = value }
  /// Reports whether the vertical offset is within one device pixel of the range end.
  public prop IsAtEndY bool { get -> scrollRange.Y == 0.0 || isAtEndY; init -> isAtEndY = value }

  /// Reports whether these metrics equal another snapshot.
  public func Equals(other ElementMetrics) bool ->
    isMounted == other.isMounted && borderBox == other.borderBox && contentBox == other.contentBox
      && scrollOffset == other.scrollOffset && scrollRange == other.scrollRange
      && rawBorderBox == other.rawBorderBox && IsAtEndX == other.IsAtEndX && IsAtEndY == other.IsAtEndY

  /// Reports whether these metrics equal another object.
  public override func Equals(obj object?) bool -> if obj is ElementMetrics other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 ->
    HashCode.Combine(isMounted, borderBox, contentBox, scrollOffset, scrollRange, rawBorderBox, IsAtEndX, IsAtEndY)
}

/// Reports whether two element metric snapshots are equal.
public func (left ElementMetrics) operator == (right ElementMetrics) bool -> left.Equals(right)

/// Reports whether two element metric snapshots differ.
public func (left ElementMetrics) operator != (right ElementMetrics) bool -> !left.Equals(right)

/// Specifies the coordinate space used by mounted text geometry queries.
public enum TextCoordinateSpace { Element; Content; Window }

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
    width > 0.0 && height > 0.0 && point.X >= x && point.X < x + width && point.Y >= y && point.Y < y + height
}

internal class ElementHandles {
  shared {
    internal func Bind(n Node, handle ElementHandle?, owner Window?) {
      let current = n.AttachedHandle
      if handle == nil && current == nil { return }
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
      if let prior = current {
        MetricSubscriptions.DetachElement(prior, owner ?? prior.AttachedWindow())
        n.AttachedHandle = nil
        prior.Detach(n)
        n.HasElementHandle = false
      }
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
      MetricSubscriptions.DetachElement(value, value.AttachedWindow())
      n.AttachedHandle = nil
      value.Detach(n)
      n.HasElementHandle = false
      return value
    }

    internal func Owns(n Node, handle ElementHandle) bool -> n.AttachedHandle == handle
    internal func Current(n Node) ElementHandle? -> n.AttachedHandle

    internal func RawBorderBox(n Node) ElementRect {
      let bounds = TransformGeometry.RawBoundsToWindow(n)
      return ElementRect{ X: float64(bounds.X), Y: float64(bounds.Y), Width: float64(bounds.W), Height: float64(bounds.H) }
    }

    internal func BorderBox(n Node) ElementRect {
      let bounds = TransformGeometry.BoundsToWindow(n)
      return ElementRect{ X: float64(bounds.X), Y: float64(bounds.Y), Width: float64(bounds.W), Height: float64(bounds.H) }
    }

    internal func ContentBox(n Node) ElementRect {
      let left = BoxGeometry.ContentLeft(n)
      let top = BoxGeometry.ContentTop(n)
      let width = BoxGeometry.ContentWidth(n)
      let height = BoxGeometry.ContentHeight(n)
      if tryNodeWindowBounds(n, left, top, width, height, out var bounds) { return bounds }
      return ElementRect{ X: float64(left), Y: float64(top), Width: float64(width), Height: float64(height) }
    }
  }
}

internal func tryNodeWindowBounds(n Node, x float32, y float32, w float32, h float32, out rect ElementRect) bool {
  let p0 = TransformGeometry.NodeToWindow(n, x, y)
  let p1 = TransformGeometry.NodeToWindow(n, x + w, y)
  let p2 = TransformGeometry.NodeToWindow(n, x, y + h)
  let p3 = TransformGeometry.NodeToWindow(n, x + w, y + h)
  if !p0.Valid || !p1.Valid || !p2.Valid || !p3.Valid {
    rect = ElementRect{}
    return false
  }
  let left = TransformGeometry.min4(p0.X, p1.X, p2.X, p3.X)
  let top = TransformGeometry.min4(p0.Y, p1.Y, p2.Y, p3.Y)
  let right = TransformGeometry.max4(p0.X, p1.X, p2.X, p3.X)
  let bottom = TransformGeometry.max4(p0.Y, p1.Y, p2.Y, p3.Y)
  rect = ElementRect{ X: float64(left), Y: float64(top), Width: float64(right - left), Height: float64(bottom - top) }
  return true
}
