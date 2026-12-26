package Goo

import System
import System.Collections.Generic
import System.Runtime.CompilerServices

internal data struct CustomLayoutChild(
  Node Node, Bounds ElementRect = default(ElementRect), Arranged bool = false)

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
  private var arrangedW float32 = -1.0F
  private var arrangedH float32 = -1.0F
  private var arrangedDensity float32
  internal var ContentWidth float32
  internal var ContentHeight float32
  private var availableSize LayoutSize
  private var activeDirection Direction = Direction.Auto
  private var activeState FlexThreadState?
  private var activeFrame uint64
  internal var RetainedAlgorithmScratch object?

  internal prop Version int64 { get -> version }
  internal prop ActiveFrame uint64 { get -> activeFrame }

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

  private func begin(isArrange bool, avail LayoutSize, dir Direction, state FlexThreadState, frame uint64) {
    if Active || CustomLayouts.Depth >= 64 {
      throw fail(" reentered custom layout or exceeded 64 nested panels.")
    }
    Active = true
    activeThreadId = Environment.CurrentManagedThreadId
    arranging = isArrange
    availableSize = avail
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
    activeDirection = Direction.Auto
    activeState = nil
    activeFrame = 0uL
  }

  internal func Measure(
    available LayoutSize, state FlexThreadState, frame uint64, direction Direction = Direction.Auto) LayoutSize {
    SyncChildren()
    if failedVersion == version { return LayoutSize(0.0, 0.0) }
    begin(false, available, direction != Direction.Auto ? direction : inheritedDir(), state, frame)
    try {
      let res = Algorithm.Measure(context, available)
      CustomLayouts.ValidateSize(res, false)
      return LayoutSize(Math.Min(res.Width, available.Width), Math.Min(res.Height, available.Height))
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

  private func ownerBasis(c LayoutConstraint) float32 ->
    c.Mode == LayoutMeasureMode.AtMost || c.Mode == LayoutMeasureMode.Exactly ? float32(c.Size) : Single.NaN

  private func clampAtMost(v float32, c LayoutConstraint) float64 ->
    Math.Max(0.0, c.Mode == LayoutMeasureMode.AtMost ? Math.Min(float64(v), c.Size) : float64(v))

  private func measureCore(
    index int32, width LayoutConstraint, height LayoutConstraint, wantBase bool, out baseline float64?) LayoutSize {
    let n = child(index).Node
    validateConstraint(width)
    validateConstraint(height)
    calls++
    if calls > Math.Min(65536, Math.Max(32, Children.Count * 16)) {
      throw fail(".MeasureChild exceeded measurement budget for child $index after $calls calls.")
    }
    baseline = nil
    if n.Display == Display.None { return LayoutSize(0.0, 0.0) }
    let eng = FlexLayoutEngine.Shared
    var req = eng.RootRequest(ownerBasis(width), ownerBasis(height), CustomLayouts.Density, EffectiveDirection())
    req.Override = FlexOverride.Capped
    req.Baseline = wantBase
    let m = eng.ResolveMargins(n, in req)
    req.Width = flexConstraint(width, m.Sum(true))
    req.Height = flexConstraint(height, m.Sum(false))
    let ts = activeState ?? FlexThreadState.Current()
    let top = ts.Arena.Top
    var measured FlexSize
    try { measured = eng.Solve(n, ref req, false, activeFrame, ts) } finally { ts.Arena.Release(top) }
    if wantBase && measured.TextBaseline { baseline = float64(m.Top + measured.Baseline) }
    return LayoutSize(
      clampAtMost(measured.Width + m.Sum(true), width),
      clampAtMost(measured.Height + m.Sum(false), height))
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

  internal func ArrangeChild(index int32, bounds ElementRect) {
    let c = child(index)
    if !arranging { throw fail(".ArrangeChild($index) ran during Measure.") }
    if c.Arranged { throw fail(".ArrangeChild($index) ran twice.") }
    CustomLayouts.ValidateSize(LayoutSize(bounds.Width, bounds.Height), false)
    let lim = float64(Single.MaxValue)
    if !(Math.Abs(bounds.X) <= lim && Math.Abs(bounds.Y) <= lim) {
      throw ArgumentOutOfRangeException("bounds")
    }
    Children[index] = CustomLayoutChild(c.Node, bounds, true)
  }

  internal func Arrange(state FlexThreadState, frame uint64) {
    SyncChildren()
    let ll = Node.LogicalLayout
    let w = MathF.Max(0.0F, ll.Snapped.W - ll.Border.Sum(true) - ll.Padding.Sum(true))
    let h = MathF.Max(0.0F, ll.Snapped.H - ll.Border.Sum(false) - ll.Padding.Sum(false))
    if failedVersion == version { return }
    if arrangedVersion == version && arrangedW == w && arrangedH == h && arrangedDensity == ll.Density { return }
    let dir = ll.Valid ? ll.Direction : inheritedDir()
    begin(true, LayoutSize(float64(w), float64(h)), dir, state, frame)
    try {
      arrangedVersion = 0L
      for i in 0 ... Children.Count { Children[i] = CustomLayoutChild(Children[i].Node) }
      Algorithm.Arrange(context, availableSize)
      ContentWidth = 0.0F
      ContentHeight = 0.0F
      for i in 0 ... Children.Count {
        let c = Children[i]
        if !c.Arranged && c.Node.Display != Display.None {
          throw fail(".Arrange omitted child '${c.Node.Key ?? "<unkeyed>"}'.")
        }
        CustomLayouts.ArrangeRoot(c.Node, c.Bounds, dir, ll.Density, state, frame)
        let r = c.Node.LogicalLayout.Snapped
        ContentWidth = Math.Max(ContentWidth, float32(c.Bounds.X) + r.X + r.W)
        ContentHeight = Math.Max(ContentHeight, float32(c.Bounds.Y) + r.Y + r.H)
      }
      if !Single.IsFinite(ContentWidth) || !Single.IsFinite(ContentHeight) {
        throw InvalidOperationException("Custom layout content extent overflowed")
      }
      arrangedW = w
      arrangedH = h
      arrangedDensity = ll.Density
      arrangedVersion = version
    } catch (error Exception) { if !catchError(error) { rethrow } }
    finally { end() }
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

    internal func ArrangeRoot(
      node Node, bounds ElementRect, dir Direction, density float32, state FlexThreadState, frame uint64
    ) {
      let eng = FlexLayoutEngine.Shared
      var req = eng.RootRequest(float32(bounds.Width), float32(bounds.Height), density, dir)
      let m = eng.ResolveMargins(node, in req)
      req.Override = FlexOverride.AssignedBox
      req.Width = FlexConstraint.Exact(req.OwnerWidth - m.Sum(true))
      req.Height = FlexConstraint.Exact(req.OwnerHeight - m.Sum(false))
      eng.ArrangeSubtreeWithState(node, ref req, frame, state)
    }
  }
}
