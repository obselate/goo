package Goo

import System
import System.Collections.Generic
import System.Runtime.CompilerServices

/// Basis is the size that percentages of the child refer to: the last measurement of this pass, or nil for the bounds.
internal data struct CustomLayoutChild(
  Node Node, Bounds ElementRect = default(ElementRect), Arranged bool = false, Basis LayoutSize? = nil)

internal class CustomLayoutState {
  internal let Node Node
  internal var Algorithm LayoutAlgorithm
  internal let Children List[CustomLayoutChild] = List[CustomLayoutChild]()
  internal var Active bool
  private let context LayoutContext
  private var arranging bool
  private var activeThreadId int32
  private var calls int32
  private var version int64 = 1L
  private var arrangedVersion int64
  /// The version for which the algorithm failed and a Cell took the error.
  private var failedVersion int64
  private var arrangedBox Rect
  private var arrangedDirection Direction
  private var arrangedDensity float32
  private var widthMode FlexMeasureMode
  private var heightMode FlexMeasureMode
  private var scrolling bool
  private var partial bool
  private var availableSize LayoutSize
  private var activeDirection Direction = Direction.Auto
  private var activeState FlexThreadState?
  private var activeFrame uint64
  internal var RetainedAlgorithmScratch object?

  internal prop Version int64 { get -> version }
  internal prop ActiveFrame uint64 { get -> activeFrame }
  internal prop WidthMode FlexMeasureMode { get -> widthMode }
  internal prop HeightMode FlexMeasureMode { get -> heightMode }
  /// Reports whether this pass left out the content of a child that scrolls by itself.
  internal prop Partial bool { get -> partial }

  internal init(node Node, algorithm LayoutAlgorithm) {
    Node = node
    Algorithm = algorithm
    context = LayoutContext(this)
  }

  internal func Invalidate() {
    version++
    FlexLayoutEngine.Invalidate(Node)
  }

  private func participates(n Node) bool -> !n.IsPortal && n.Position != PositionType.Absolute

  internal func SyncChildren() {
    let nc = Node.Children
    var slot = 0
    for i in 0 ... nc.Count {
      let c = nc[i]
      if !participates(c) { continue }
      if slot < Children.Count && Children[slot].Node == c {
        slot++
        continue
      }
      Children.RemoveRange(slot, Children.Count - slot)
      for j in i ... nc.Count { if participates(nc[j]) { Children.Add(CustomLayoutChild(nc[j])) } }
      version++
      return
    }
    if slot < Children.Count {
      Children.RemoveRange(slot, Children.Count - slot)
      version++
    }
  }

  internal func ChildInvalidated() { if !Active { version++ } }

  private func readActive[T](v T) T {
    requireActive()
    return v
  }

  internal func ChildCount() int32 -> readActive(Children.Count)
  internal func EffectiveDensity() float64 -> readActive(float64(CustomLayouts.Density))
  internal func ContextVersion() int64 -> readActive(version)

  private func inheritedDir() Direction {
    var cur Node? = Node
    while let n = cur {
      if n.Direction != Direction.Auto { return n.Direction }
      if n.LogicalLayout.Valid { return n.LogicalLayout.Direction }
      cur = n.Parent
    }
    return Direction.LeftToRight
  }

  internal func EffectiveDirection() Direction ->
    readActive(activeDirection != Direction.Auto ? activeDirection
      : (Node.LogicalLayout.Valid ? Node.LogicalLayout.Direction : inheritedDir()))

  private func gap(h bool) float64 {
    requireActive()
    let dim = h ? availableSize.Width : availableSize.Height
    return float64(FlexLayoutEngine.Shared.Gap(Node, h, Double.IsFinite(dim) ? float32(dim) : Single.NaN))
  }

  internal func RowGap() float64 -> gap(false)
  internal func ColumnGap() float64 -> gap(true)
  internal func ChildDisplay(index int32) Display -> child(index).Node.Display

  internal func TryGetChildTrait[T any](index int32, key LayoutKey[T], out value T) bool {
    if key == nil { throw ArgumentNullException("key") }
    return LayoutTraits.TryGetNode(child(index).Node, key, out value)
  }

  internal func ChildTrait[T any](index int32, key LayoutKey[T]) T {
    TryGetChildTrait(index, key, out var value)
    return value
  }

  private func fail(msg string) InvalidOperationException ->
    InvalidOperationException("${Algorithm.GetType().Name}$msg")

  private func requireActive() {
    if !Active || Node.Retired || activeThreadId != Environment.CurrentManagedThreadId {
      throw fail(" used an inactive LayoutContext or wrong thread.")
    }
  }

  private func child(index int32) CustomLayoutChild {
    requireActive()
    if index < 0 || index >= Children.Count { throw ArgumentOutOfRangeException("index") }
    return Children[index]
  }

  private func limit(c FlexConstraint) float64 ->
    c.Mode == FlexMeasureMode.Unbounded ? Double.PositiveInfinity : float64(c.Size)

  private func begin(
    isArrange bool, w FlexConstraint, h FlexConstraint, dir Direction, state FlexThreadState, frame uint64) {
    if Active || CustomLayouts.Depth >= 64 {
      throw fail(" reentered custom layout or exceeded 64 nested panels.")
    }
    Active = true
    activeThreadId = Environment.CurrentManagedThreadId
    arranging = isArrange
    widthMode = w.Mode
    heightMode = h.Mode
    partial = false
    availableSize = LayoutSize(limit(w), h.Mode == FlexMeasureMode.MinContent ? Double.PositiveInfinity : limit(h))
    activeDirection = dir
    activeState = state
    activeFrame = frame
    calls = 0
    CustomLayouts.Depth++
  }

  private func end() {
    CustomLayouts.Depth--
    Active = false
    arranging = false
    scrolling = false
    activeDirection = Direction.Auto
    activeState = nil
    activeFrame = 0uL
  }

  internal func Measure(
    w FlexConstraint, h FlexConstraint, state FlexThreadState, frame uint64, dir Direction, scroll bool = false) LayoutSize {
    SyncChildren()
    if failedVersion == version { return LayoutSize(0.0, 0.0) }
    begin(false, w, h, dir, state, frame)
    scrolling = scroll
    try {
      let res = Algorithm.Measure(context, availableSize)
      CustomLayouts.ValidateSize(res, false)
      return res
    } catch (error Exception) {
      if !catchError(error) { rethrow }
      return LayoutSize(0.0, 0.0)
    } finally { end() }
  }

  private func catchError(error Exception) bool {
    if !CellOwnership.CatchError(Node, error) { return false }
    failedVersion = version
    return true
  }

  internal func ResolveLength(value Length, axis LayoutAxis) float64? {
    requireActive()
    if axis != LayoutAxis.Horizontal && axis != LayoutAxis.Vertical { throw ArgumentOutOfRangeException("axis") }
    if value.Unit == LengthUnit.Auto || value.IsIntrinsic { return nil }
    if !value.IsFinite { throw ArgumentOutOfRangeException("value") }
    if value.Unit == LengthUnit.Percent {
      let b = float32(axis == LayoutAxis.Horizontal ? availableSize.Width : availableSize.Height)
      return if Single.IsFinite(b) { float64(value.Value * b / 100.0F) } else { nil }
    }
    return float64(LengthDeclarations.Pixels(value, Node, CustomLayouts.ViewportWidth, CustomLayouts.ViewportHeight, false))
  }

  private func validateConstraint(c LayoutConstraint) {
    let sized = c.Mode == LayoutMeasureMode.AtMost || c.Mode == LayoutMeasureMode.Exactly
    if sized ? !CustomLayouts.ValidDim(c.Size, false) : (c.Mode != LayoutMeasureMode.Unbounded && c.Mode != LayoutMeasureMode.MinContent) {
      throw ArgumentOutOfRangeException("constraint")
    }
  }

  private func flexConstraint(c LayoutConstraint, margin float32) FlexConstraint -> switch c.Mode {
    case LayoutMeasureMode.Exactly: FlexConstraint.Exact(float32(c.Size) - margin)
    case LayoutMeasureMode.AtMost: FlexConstraint.Cap(float32(c.Size) - margin)
    case LayoutMeasureMode.MinContent: FlexConstraint.Minimum()
    case _: FlexConstraint{}
  }

  private func isKnown(len NodeLength, c LayoutConstraint) bool -> Overlay.IsSet(len) || c.Mode == LayoutMeasureMode.Exactly

  private func ownerBasis(c LayoutConstraint) float64 ->
    c.Mode == LayoutMeasureMode.AtMost || c.Mode == LayoutMeasureMode.Exactly ? c.Size : Double.NaN

  /// While the container asks for its minimum, a limit asks for the minimum of the child.
  /// A child that scrolls by itself does not add its content to the scroll range.
  private func passConstraint(n Node, c LayoutConstraint, h bool) LayoutConstraint {
    if c.Mode == LayoutMeasureMode.Exactly || (h ? widthMode : heightMode) != FlexMeasureMode.MinContent { return c }
    if scrolling && (h ? n.OverflowX : n.OverflowY) == Overflow.Scroll && !Overlay.IsSet(h ? n.Width : n.Height) {
      partial = true
      return LayoutConstraint.Exactly(0.0)
    }
    return h && c.Mode == LayoutMeasureMode.AtMost ? LayoutConstraint.MinContent : c
  }

  private func measureCore(
    index int32, givenWidth LayoutConstraint, givenHeight LayoutConstraint, wantBase bool, out baseline float64?) LayoutSize {
    let _ = child(index)
    validateConstraint(givenWidth)
    validateConstraint(givenHeight)
    calls++
    if calls > Math.Min(65536, Math.Max(32, Children.Count * 16)) {
      throw fail(".MeasureChild exceeded measurement budget for child $index after $calls calls.")
    }
    return solveChild(index, givenWidth, givenHeight, nil, wantBase, out baseline)
  }

  private func solveChild(
    index int32, givenWidth LayoutConstraint, givenHeight LayoutConstraint, basis LayoutSize?, wantBase bool, out baseline float64?
  ) LayoutSize {
    let c = Children[index]
    let n = c.Node
    baseline = nil
    if n.Display == Display.None { return LayoutSize(0.0, 0.0) }
    let eng = FlexLayoutEngine.Shared
    let (width, height) = (passConstraint(n, givenWidth, true), passConstraint(n, givenHeight, false))
    var req = FlexRequest{
      OwnerWidth: float32(basis?.Width ?? ownerBasis(width)), OwnerHeight: float32(basis?.Height ?? ownerBasis(height)),
      Direction: EffectiveDirection(), Density: CustomLayouts.Density, Baseline: wantBase
    }
    if arranging {
      Children[index] = CustomLayoutChild(n, c.Bounds, c.Arranged, LayoutSize(float64(req.OwnerWidth), float64(req.OwnerHeight)))
    }
    let m = eng.ResolveMargins(n, in req)
    req.Width = flexConstraint(width, m.Sum(true))
    req.Height = flexConstraint(height, m.Sum(false))
    // A limit does not cut the axis that the AspectRatio gives.
    if n.AspectRatio > 0.0F {
      if isKnown(n.Height, height) && width.Mode == LayoutMeasureMode.AtMost { req.Width = FlexConstraint{} }
      else if isKnown(n.Width, width) && height.Mode == LayoutMeasureMode.AtMost { req.Height = FlexConstraint{} }
    }
    let ts = activeState ?? FlexThreadState.Current()
    let top = ts.Arena.Top
    var measured FlexSize
    try { measured = eng.Solve(n, ref req, false, activeFrame, ts) } finally { ts.Arena.Release(top) }
    if wantBase && measured.TextBaseline { baseline = float64(m.Top + measured.Baseline) }
    return LayoutSize(
      Math.Max(0.0, float64(measured.Width + m.Sum(true))), Math.Max(0.0, float64(measured.Height + m.Sum(false))))
  }

  internal func MeasureChild(index int32, available LayoutSize) LayoutSize {
    CustomLayouts.ValidateSize(available, true)
    return measureCore(index, LayoutConstraint.AtMost(available.Width), LayoutConstraint.AtMost(available.Height), false, out _)
  }

  internal func MeasureChild(index int32, width LayoutConstraint, height LayoutConstraint) LayoutSize ->
    measureCore(index, width, height, false, out _)

  internal func MeasureChildBaseline(index int32, width LayoutConstraint, height LayoutConstraint) float64? {
    measureCore(index, width, height, true, out var baseline)
    return baseline
  }

  internal func GetScratch[T class init()]() T {
    requireActive()
    if let existing = RetainedAlgorithmScratch as T? { return existing }
    let created = T()
    RetainedAlgorithmScratch = created
    return created
  }

  /// Lets percentages of each child refer to the bounds that it gets next.
  internal func ForgetMeasurements() {
    for i in 0 ... Children.Count { Children[i] = CustomLayoutChild(Children[i].Node) }
  }

  internal func ArrangeChild(index int32, bounds ElementRect, hAlign LayoutAlign, vAlign LayoutAlign) {
    let c = child(index)
    if !arranging { throw fail(".ArrangeChild($index) ran during Measure.") }
    if c.Arranged { throw fail(".ArrangeChild($index) ran twice.") }
    CustomLayouts.ValidateSize(LayoutSize(bounds.Width, bounds.Height), false)
    let lim = float64(Single.MaxValue)
    if !(Math.Abs(bounds.X) <= lim && Math.Abs(bounds.Y) <= lim && bounds.Right <= lim && bounds.Bottom <= lim) {
      throw ArgumentOutOfRangeException("bounds")
    }
    Overlay.CheckAlign(hAlign, "horizontal")
    Overlay.CheckAlign(vAlign, "vertical")
    let (n, basis) = (c.Node, c.Basis ?? LayoutSize(bounds.Width, bounds.Height))
    var box = bounds
    if !Overlay.Fills(n, hAlign, vAlign) {
      let size = solveChild(index, Overlay.SlotConstraint(n, hAlign, vAlign, true, bounds.Width),
        Overlay.SlotConstraint(n, hAlign, vAlign, false, bounds.Height), basis, false, out _)
      box = ElementRect{
        X: bounds.X + Overlay.AlignOffset(hAlign, bounds.Width, size.Width, EffectiveDirection() == Direction.RightToLeft),
        Y: bounds.Y + Overlay.AlignOffset(vAlign, bounds.Height, size.Height, false), Width: size.Width, Height: size.Height
      }
    }
    Children[index] = CustomLayoutChild(n, box, true, basis)
  }

  /// On an axis that scrolls, the content area is at least as big as the content.
  private func scrollSize(w float32, h float32, dir Direction, state FlexThreadState, frame uint64) (float32, float32) {
    let (scrollX, scrollY) = (Node.OverflowX == Overflow.Scroll, Node.OverflowY == Overflow.Scroll)
    var (width, height) = (w, h)
    if scrollX {
      let hc = scrollY ? FlexConstraint{} : FlexConstraint.Exact(h)
      width = MathF.Max(w, float32(Measure(FlexConstraint.Minimum(), hc, state, frame, dir, true).Width))
    }
    if scrollY {
      height = MathF.Max(h, float32(Measure(FlexConstraint.Exact(width), FlexConstraint.Minimum(), state, frame, dir, true).Height))
    }
    return (width, height)
  }

  internal func Arrange(state FlexThreadState, frame uint64) {
    SyncChildren()
    let ll = Node.LogicalLayout
    let box = Rect{
      X: ll.Border.Left + ll.Padding.Left, Y: ll.Border.Top + ll.Padding.Top,
      W: MathF.Max(0.0F, ll.Raw.W - ll.Border.Sum(true) - ll.Padding.Sum(true)),
      H: MathF.Max(0.0F, ll.Raw.H - ll.Border.Sum(false) - ll.Padding.Sum(false))
    }
    let dir = ll.Valid ? ll.Direction : inheritedDir()
    if arrangedVersion == version && arrangedBox == box && arrangedDirection == dir && arrangedDensity == ll.Density { return }
    let (w, h) = scrollSize(box.W, box.H, dir, state, frame)
    if failedVersion == version { return }
    runArrange(w, h, dir, state, frame, true)
    arrangedBox = box
    arrangedDirection = dir
    arrangedDensity = ll.Density
  }

  /// Returns the first text baseline of the children in a content area of this size, or NaN without text.
  internal func Baseline(w float32, h float32, dir Direction, state FlexThreadState, frame uint64) float32 {
    SyncChildren()
    return failedVersion == version ? Single.NaN : runArrange(w, h, dir, state, frame, false)
  }

  private func runArrange(
    w float32, h float32, dir Direction, state FlexThreadState, frame uint64, commit bool) float32 {
    begin(true, FlexConstraint.Exact(w), FlexConstraint.Exact(h), dir, state, frame)
    try {
      arrangedVersion = 0L
      ForgetMeasurements()
      Algorithm.Arrange(context, availableSize)
      for i in 0 ... Children.Count {
        let c = Children[i]
        if c.Node.Display == Display.None { continue }
        if !c.Arranged { throw fail(".Arrange omitted child '${c.Node.Key ?? "<unkeyed>"}'.") }
        let baseline = FlexLayoutEngine.Shared.SolveCustomChild(Node, in c, dir, commit, frame, state)
        if !commit && Single.IsFinite(baseline) { return baseline }
      }
      if commit { arrangedVersion = version }
    } catch (error Exception) { if !catchError(error) { rethrow } }
    finally { end() }
    return Single.NaN
  }
}

internal class CustomLayouts {
  shared {
    @ThreadStatic internal var Depth int32
    @ThreadStatic internal var ViewportWidth float32
    @ThreadStatic internal var ViewportHeight float32
    @ThreadStatic internal var Density float32

    internal func Remove(node Node) { Configure(node, nil) }
    internal func BlobValue(blob Element) LayoutAlgorithm? -> blob.Rare?.CustomLayout
    internal func State(node Node) CustomLayoutState? -> node.RetainedCustomLayout

    internal func SetBlobValue(blob Element, algorithm LayoutAlgorithm?) {
      if let v = algorithm { blob.EnsureRare().CustomLayout = v }
      else if let rare = blob.Rare { rare.CustomLayout = nil }
    }

    internal func Configure(node Node, algorithm LayoutAlgorithm?) bool {
      let cur = node.RetainedCustomLayout
      if let sel = algorithm {
        if let s = cur {
          if Object.ReferenceEquals(s.Algorithm, sel) || s.Algorithm.Equals(sel) { return false }
          s.Algorithm = sel
          s.RetainedAlgorithmScratch = nil
          s.Invalidate()
          return true
        }
        node.RetainedCustomLayout = CustomLayoutState(node, sel)
      } else {
        guard let s = cur else { return false }
        if s.Active {
          throw InvalidOperationException("${s.Algorithm.GetType().Name} changed custom layout in callback.")
        }
        node.RetainedCustomLayout = nil
      }
      FlexLayoutEngine.Invalidate(node)
      return true
    }

    internal func ValidateSize(value LayoutSize, unbounded bool) {
      if !ValidDim(value.Width, unbounded) || !ValidDim(value.Height, unbounded) {
        throw ArgumentOutOfRangeException("size", "Layout sizes must be nonnegative and finite.")
      }
    }

    internal func ValidDim(v float64, unbounded bool) bool ->
      v >= 0.0 && (v <= float64(Single.MaxValue) || (unbounded && Double.IsPositiveInfinity(v)))
  }
}
