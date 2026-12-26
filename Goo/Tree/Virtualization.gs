package Goo

import System
import System.Collections.Generic

internal sealed class VirtualRetainedBlob : Blob {
  shared {
    internal let Unkeyed VirtualRetainedBlob = VirtualRetainedBlob(nil)
  }
  internal init(key string?) : base(BlobKind.VirtualRetained, nil) { Key = key }
  internal override func coreBlob() { }
}

internal data struct VirtualPlacement(
  Index int32 = 0, X float32 = 0.0F, Y float32 = 0.0F, W float32 = 0.0F, H float32 = 0.0F,
  HasW bool = false, HasH bool = false, Item bool = false, ContentKeyed bool = false) { }

internal data struct VirtualExtent(Width float32 = 0.0F, Height float32 = 0.0F) { }

internal data struct VirtualEntry(Marker VirtualRetainedBlob, Placement VirtualPlacement,
  ComponentType Type?) { }
internal data struct VirtualAnchorNode(Mount NodeMount, Y float32) { }
internal data struct VirtualRowStorage(Root Node, ComponentType Type, Nodes int32, Bytes int32) { }
private data struct CoreSubTreePendingScroll(X float32, Y float32, TargetX float32, TargetY float32) { }

private struct VndPend {
  internal var Source VirtualSource?
  internal var Owner Node?
  internal var Scroll CoreSubTreePendingScroll?
  internal var AnchorKey string?
  internal var Extent VirtualExtent
  internal var Count int32
  internal var CtxVer int64
  internal var Geo bool
  internal var Size bool
  internal var A11y bool
}

private struct VndScroll {
  internal var Key string?
  internal var Align ScrollAlignment
  internal var Anchor Point?
  internal var ReqOffset Point
  internal var Waiting bool
  internal var Settle bool
}

private sealed class CoreSubTreeRowPool {
  internal let Rows List[VirtualRowStorage] = List[VirtualRowStorage]()
  internal var Nodes int32
  internal var Bytes int32

  internal func Clear() {
    Rows.Clear()
    Nodes = 0
    Bytes = 0
  }

  internal func Push(r VirtualRowStorage) {
    Rows.Add(r)
    Nodes += r.Nodes
    Bytes += r.Bytes
  }

  internal func Pop(i int32) VirtualRowStorage {
    let r = Rows[i]
    Rows.RemoveAt(i)
    Nodes -= r.Nodes
    Bytes -= r.Bytes
    return r
  }

  internal func PopLast() VirtualRowStorage -> Pop(Rows.Count - 1)
}

internal sealed class VirtualNodeState {
  private const MaxRows int32 = 32
  private const MaxBytes int32 = 1048576
  private const NodeBytes int32 = 1440

  private var current VirtualState?
  private var pending VirtualState?
  private var source VirtualSource?
  private var mounted Dictionary[string, VirtualEntry] =
    Dictionary[string, VirtualEntry](StringComparer.Ordinal)
  private var next Dictionary[string, VirtualEntry] =
    Dictionary[string, VirtualEntry](StringComparer.Ordinal)
  private let children List[Blob] = List[Blob]()
  private var placements List[VirtualPlacement] = List[VirtualPlacement]()
  private var pendPlace List[VirtualPlacement] = List[VirtualPlacement]()
  private var pd VndPend
  private var sc VndScroll = VndScroll{ Settle: true }
  internal var LastGeometryChanged bool
  internal var LastAccessibilityChanged bool
  private let viewport VirtualViewport = VirtualViewport()
  private let output VirtualOutput = VirtualOutput()
  private var listItems bool
  private var extent VirtualExtent
  private var count int32
  private var anchorNodes List[VirtualAnchorNode] = List[VirtualAnchorNode]()
  private var pendAnchors List[VirtualAnchorNode] = List[VirtualAnchorNode]()
  private var anchorKey string?
  private var anchorScrollY float32
  internal var Context ContextFrame?
  private var ctxLineage uint64
  internal var Owner Window?
  internal var DeclaringCell Cell?
  /// The rows failed and a Cell took the error. They stay as they are until the Virtual is built again.
  internal var Failed bool
  internal prop Writer Cell? { get -> CallbackOwner ?? DeclaringCell }
  internal var CallbackOwner Cell?
  private var ctxReader ContextReader?
  private var stateReads StateReadScope?
  private var ctxDirty bool
  internal var ContextCause LayoutCause
  private var ctxVersion int64
  private var pixelScale float32 = 1.0F
  private let recycled CoreSubTreeRowPool = CoreSubTreeRowPool()
  private let retiring CoreSubTreeRowPool = CoreSubTreeRowPool()
  private var rowLimit int32
  private var nodeLimit int32

  internal prop RecycledRowCount int32 { get -> recycled.Rows.Count }
  internal prop RecycledNodeCount int32 { get -> recycled.Nodes }
  internal prop RecycledStorageBytes int32 { get -> recycled.Bytes }
  internal prop PlacementCount int32 { get -> placements.Count }
  internal func PlacementAt(index int32) VirtualPlacement -> placements[index]
  internal prop ContextVersion int64 { get -> ctxVersion }
  internal prop IsWaitingForKey bool { get -> sc.Waiting && sc.Key != nil }
  internal prop IsScrollSettling bool { get -> sc.Key != nil }
  internal func Extent() VirtualExtent? -> if current == nil { nil } else { extent }
  internal func ItemCount() int32? -> if current == nil { nil } else { count }

  private func swap[T](ref a T, ref b T) {
    let tmp = a
    a = b
    b = tmp
  }

  private func clearRecycledRows() {
    recycled.Clear()
    retiring.Clear()
  }

  private func withView[T](n Node, body Func[VirtualState, T], fallback T) T {
    guard let state = current else { return fallback }
    let prev = viewport.Bind(n)
    let prevCtx = enterContext()
    ctxReader?.Begin()
    try { return body(state) }
    catch (_ Exception) {
      ctxReader?.Cancel()
      rethrow
    } finally {
      viewport.Bind(prev)
      ContextEnvironment.Current = prevCtx
    }
  }

  private func updateRecyclingLimit(n Node) {
    rowLimit = Math.Min(MaxRows, n.Children.Count)
    nodeLimit = countNodes(n, MaxBytes / NodeBytes) - 1
    while recycled.Rows.Count > rowLimit || recycled.Nodes > nodeLimit { let _ = recycled.PopLast() }
    while retiring.Rows.Count > 0 && (retiring.Rows.Count + recycled.Rows.Count > rowLimit
      || retiring.Nodes + recycled.Nodes > nodeLimit) { let _ = retiring.PopLast() }
  }

  private func countNodes(n Node, limit int32) int32 {
    var total = 1
    for i in 0 ... n.Children.Count {
      if total >= limit { break }
      total += countNodes(n.Children[i], limit - total)
    }
    return total
  }

  private func chargeStorage(n Node, ref nodes int32, ref bytes int32) bool {
    if n.Kind == NodeKind.Entry || n.Kind == NodeKind.Editor
      || n.MountGeneration == uint64.MaxValue { return false }
    nodes++
    bytes += NodeBytes
    let cap = n.ChildrenCapacity
    if bytes > MaxBytes || (cap > 0 && (cap > (MaxBytes - bytes) / 8 || bytes + 24 + cap * 8 > MaxBytes)) {
      return false
    }
    if cap > 0 { bytes += 24 + cap * 8 }
    for i in 0 ... n.Children.Count {
      if !chargeStorage(n.Children[i], ref nodes, ref bytes) { return false }
    }
    return true
  }

  internal func CaptureRetirement(n Node) VirtualRowStorage? {
    if current == nil || (pending != nil && pending != current) { return nil }
    guard let owner = Owner, let key = n.Key else { return nil }
    if !mounted.TryGetValue(key, out var e) || n.Children.Count != 1
      || !owner.CanRecycleVirtualRow(n) { return nil }
    guard let type = e.ComponentType else { return nil }
    var nodes = 0
    var bytes = 0
    return if chargeStorage(n, ref nodes, ref bytes) { VirtualRowStorage(n, type, nodes, bytes) }
      else { nil }
  }

  internal func Quarantine(row VirtualRowStorage) {
    guard let owner = Owner else { return }
    if row.Nodes > nodeLimit || row.Bytes > MaxBytes { return }
    while recycled.Rows.Count > 0 && (retiring.Rows.Count + recycled.Rows.Count >= rowLimit
      || retiring.Nodes + recycled.Nodes + row.Nodes > nodeLimit
      || retiring.Bytes + recycled.Bytes + row.Bytes > MaxBytes) { let _ = recycled.PopLast() }
    if retiring.Rows.Count >= rowLimit || retiring.Nodes + row.Nodes > nodeLimit
      || retiring.Bytes + row.Bytes > MaxBytes { return }
    retiring.Push(row)
    owner.QueueVirtualRetirements(this)
  }

  internal func FinishRetirements(owner Window) {
    if Owner != owner { return }
    try {
      while retiring.Rows.Count > 0 {
        let row = retiring.PopLast()
        if row.Root.Parent?.Children.Contains(row.Root) == true { continue }
        NodeLifecycle.ResetForReuse(row.Root)
        recycled.Push(row)
      }
    } catch (_ Exception) {
      clearRecycledRows()
      rethrow
    }
  }

  internal func TakeRecycledRow(type Type) Node? {
    if pending != nil && pending != current { return nil }
    var i = recycled.Rows.Count
    while i > 0 {
      i--
      if recycled.Rows[i].ComponentType == type { return recycled.Pop(i).Root }
    }
    return nil
  }

  internal func BindContext(frame ContextFrame?, owner Window?, callbackOwner Cell?) {
    let ver = frame?.LineageVersion ?? 0uL
    let changed = Context != frame || ctxLineage != ver || Owner != owner || CallbackOwner != callbackOwner
    if changed { clearRecycledRows() }
    if Owner != owner || CallbackOwner != callbackOwner {
      stateReads?.Dispose()
      stateReads = nil
    }
    let rebound = Owner != nil
    Context = frame
    ctxLineage = ver
    Owner = owner
    CallbackOwner = callbackOwner
    if let r = ctxReader {
      r.Frame = frame
      r.Window = owner
      if changed { r.Refresh() }
    }
    if changed && rebound { InvalidateContext() }
  }

  internal func EnsureContextReader() ContextReader {
    let r = ctxReader ??= ContextReader{Window: Owner, Frame: Context, Virtual: this}
    r.Begin()
    return r
  }

  internal func InvalidateContext() {
    ctxVersion++
    ctxDirty = true
    ContextCause = LayoutOrigin.Combine(ContextCause, LayoutOrigin.Current)
    Owner?.ContextVirtualInvalidated()
  }

  internal func InvalidateForHotReload() {
    clearRecycledRows()
    InvalidateContext()
  }

  internal func RefreshPixelScale() {
    let scale = Owner?.RenderScale.X ?? 1.0F
    if scale == pixelScale { return }
    pixelScale = scale
    InvalidateContext()
  }

  internal func ContextAffected(source ContextFrame, lineageChanged bool) bool {
    var cur = Context
    while let frame = cur {
      if lineageChanged && frame == source { return true }
      if !lineageChanged && frame.Key == source.Key { return frame == source }
      cur = frame.Parent
    }
    return !lineageChanged && Owner?.ContextValue(source.Key) == source
  }

  private func enterContext(stateCallback bool = false) ContextEnvironment ->
    ContextEnvironment.Enter(ContextEnvironment{Window: Owner, Frame: Context,
      Reader: ctxReader, Virtual: this, StateCallback: stateCallback})

  internal func Prepare(n Node, source VirtualSource, items bool) IList[Blob] {
    Cancel()
    Failed = false
    pd.Source = source
    ctxReader?.BeginState()
    let prevCtx = enterContext(true)
    try {
      var state VirtualState?
      try { state = source.State(current) }
      catch (_ Exception) {
        clearRecycledRows()
        current?.Cancel()
        ctxReader?.Cancel()
        rethrow
      }
      if state == nil {
        throw InvalidOperationException(
          "${source.GetType().Name}.State returned nil: " +
          "return a VirtualState instance for this Virtual element.")
      }
      if state != current { clearRecycledRows() }
      return realize(n, state, items)
    } finally { ContextEnvironment.Current = prevCtx }
  }

  internal func NeedsRefresh(n Node) bool {
    guard let state = Failed ? nil : current else { return false }
    let prev = viewport.Bind(n)
    let prevCtx = enterContext()
    ctxReader?.Begin()
    try {
      let req = state.NeedsRealize(viewport)
      let setl = needsScroll(n, state)
      let anch = Math.Abs(anchorDelta(n)) > 0.01F
      if !req && !setl && !sc.Waiting { sc.Key = nil }
      if !ctxDirty && !req && !setl && !anch { ctxReader?.Commit(true) }
      return ctxDirty || req || setl || anch
    } catch (error Exception) {
      ctxReader?.Cancel()
      Failed = Writer?.CatchError(error, Writer!!) != nil
      if !Failed { rethrow }
      return false
    } finally {
      viewport.Bind(prev)
      ContextEnvironment.Current = prevCtx
    }
  }

  internal func PrepareRefresh(n Node) IList[Blob] {
    guard let state = current else { throw InvalidOperationException("Virtual state is unavailable") }
    let isList = AccessibilityMetadata.Value(n)?.Role == AccessibilityRole.List
    if let retained = source && ctxDirty { return Prepare(n, retained, isList) }
    Cancel(true)
    return realize(n, state, isList)
  }

  internal func ScrollOffsetForKey(n Node, key string, alignment ScrollAlignment, anchor Point? = nil) Point? ->
    withView[Point?](n, state -> {
      let result = itemOffset(n, state, key, alignment, anchor)
      ctxReader?.Commit(true)
      return result
    }, nil)

  internal func RequestScroll(key string, alignment ScrollAlignment, anchor Point?, offset Point) {
    sc = VndScroll{ Key: key, Align: alignment, Anchor: anchor, ReqOffset: offset, Settle: true }
  }

  internal func RequestPendingScroll(key string, alignment ScrollAlignment, settle bool, offset Point) {
    sc = VndScroll{ Key: key, Align: alignment, ReqOffset: offset, Waiting: true, Settle: settle }
  }

  internal func CancelScroll() {
    sc.Key = nil
    sc.Waiting = false
  }

  internal func VisibleAnchor(n Node) VirtualScrollAnchor? {
    let l = BoxGeometry.ContentLeft(n)
    let r = l + BoxGeometry.ViewportWidth(n)
    let t = BoxGeometry.ContentTop(n)
    let bot = t + BoxGeometry.ViewportHeight(n)
    var first Node?
    var fb TransformBounds
    for i in 0 ... n.Children.Count {
      let c = n.Children[i]
      let b = TransformGeometry.BoundsToNode(c, n)
      if b.H > 0.0F && b.W > 0.0F && b.Y < bot && b.Y + b.H > t && b.X < r && b.X + b.W > l
        && (first == nil || b.Y < fb.Y || (b.Y == fb.Y && b.X < fb.X)) {
        first = c
        fb = b
      }
    }
    return if let c = first, let key = c.Key {
      VirtualScrollAnchor(key, Point{ X: float64(fb.X - l), Y: float64(fb.Y - t) })
    } else { nil }
  }

  private func itemOffset(n Node, state VirtualState, key string, alignment ScrollAlignment, anchor Point?) Point? {
    guard let b = state.BoundsOf(viewport, key) else { return nil }
    if !Double.IsFinite(b.X) || !Double.IsFinite(b.Y) || !validExtent(b.Width) || !validExtent(b.Height) {
      throw InvalidOperationException("Virtual item bounds must be finite")
    }
    let frac = alignment == ScrollAlignment.Center ? 0.5 : alignment == ScrollAlignment.End ? 1.0 : 0.0
    var x = b.X - (anchor?.X ?? (viewport.Size.Width - b.Width) * frac)
    var y = b.Y - (anchor?.Y ?? (viewport.Size.Height - b.Height) * frac)
    if alignment == ScrollAlignment.Nearest {
      x = nearestOffset(float64(n.ScrollX), b.X, b.Width, viewport.Size.Width)
      y = nearestOffset(float64(n.ScrollY), b.Y, b.Height, viewport.Size.Height)
    }
    let sz = pending == state
      ? output.ContentSize : LayoutSize(float64(extent.Width), float64(extent.Height))
    return Point{
      X: scrollOffset(n, x, sz.Width, viewport.Size.Width),
      Y: scrollOffset(n, y, sz.Height, viewport.Size.Height),
    }
  }

  private func scrollOffset(n Node, value float64, content float64, view float64) float64 {
    let maxVal = MathF.Max(0.0F, float32(content) - float32(view))
    return value >= float64(maxVal) ? float64(scrollRange(n, maxVal)) : Math.Max(0.0, value)
  }

  private func nearestOffset(off float64, start float64, size float64, view float64) float64 ->
    size > view ? Math.Clamp(off, start, start + size - view) : Math.Clamp(off, start + size - view, start)

  private func needsScroll(n Node, state VirtualState) bool {
    guard let key = sc.Key else { return false }
    if !sc.Waiting && (Math.Abs(float64(n.ScrollX) - sc.ReqOffset.X) > 0.01
      || Math.Abs(float64(n.ScrollY) - sc.ReqOffset.Y) > 0.01) {
      sc.Key = nil
      return false
    }
    guard let target = itemOffset(n, state, key, sc.Align, sc.Anchor) else {
      if !sc.Waiting { sc.Key = nil }
      return false
    }
    return sc.Waiting || Math.Abs(target.X - float64(n.ScrollX)) > 0.01
      || Math.Abs(target.Y - float64(n.ScrollY)) > 0.01
  }

  private func scrollDeltaY(n Node) float32 ->
    n.ScrollX == n.PlacedScrollX && n.ScrollY == n.PlacedScrollY ? 0.0F
      : TransformGeometry.ContentPoint(n, 0.0F, 0.0F, n.ScrollX, n.ScrollY).Y - TransformGeometry.ContentPoint(n, 0.0F, 0.0F).Y

  private func findChild(n Node, key string?) Node? {
    if key == nil { return nil }
    for i in 0 ... n.Children.Count { if n.Children[i].Key == key { return n.Children[i] } }
    return nil
  }

  private func anchorDelta(n Node) float32 {
    if n.ScrollY == 0.0F || Math.Abs(n.ScrollY - anchorScrollY) > 0.01F { return 0.0F }
    guard let child = findChild(n, anchorKey) else { return 0.0F }
    for j in 0 ... anchorNodes.Count {
      let e = anchorNodes[j]
      guard let ret = e.Mount.Current else { continue }
      var p = ret.Parent
      while let cand = p {
        if cand == child { return TransformGeometry.BoundsToNode(ret, n).Y - BoxGeometry.ContentTop(n) - e.Y - scrollDeltaY(n) }
        p = cand.Parent
      }
    }
    return 0.0F
  }

  private func captureAnchor(n Node, key string?, delta float32 = 0.0F) {
    pendAnchors.Clear()
    pd.AnchorKey = key
    guard let child = findChild(n, key) else { return }
    let top = BoxGeometry.ContentTop(n)
    captureDesc(child, n, top, top + BoxGeometry.ViewportHeight(n), delta + scrollDeltaY(n))
  }

  private func captureDesc(n Node, view Node, top float32, bottom float32, delta float32) {
    if n.Children.Count == 0 {
      let b = TransformGeometry.BoundsToNode(n, view)
      if b.H > 0.0F && b.Y < bottom && b.Y + b.H > top {
        pendAnchors.Add(VirtualAnchorNode(NodeMount(n), b.Y - top - delta))
      }
      return
    }
    for i in 0 ... n.Children.Count { captureDesc(n.Children[i], view, top, bottom, delta) }
  }

  internal func TryGetItemPosition(key string, listItem bool, out position int32) bool {
    if mounted.TryGetValue(key, out var e) && e.Placement.Item == listItem {
      position = e.Placement.Index
      return true
    }
    position = 0
    return false
  }

  private func realize(n Node, state VirtualState, items bool) IList[Blob] {
    pending = state
    let src = pd.Source
    pd = VndPend{ Source: src, CtxVer: ctxVersion }
    pendPlace.Clear()
    listItems = items
    let prev = viewport.Bind(n)
    ctxReader?.Begin()
    let prevCtx = enterContext()
    output.Bind(this)
    let sr = stateReads ??= StateReadScope(() -> InvalidateContext())
    sr.Window = Owner
    let prevReads = sr.Enter(!ctxDirty && state == current)
    var ok = false
    try {
      state.Realize(viewport, output)
      let delta = anchorDelta(n)
      if let key = sc.Key {
        if let target = itemOffset(n, state, key, sc.Align, sc.Anchor) {
          output.ScrollOffset = target
          sc.Waiting = false
          if !sc.Settle { sc.Key = nil }
        } else if !sc.Waiting { sc.Key = nil }
        captureAnchor(n, nil)
      } else {
        var sd = 0.0F
        if output.AnchorKey == anchorKey && Math.Abs(delta) > 0.01F {
          let off = output.ScrollOffset ?? viewport.ScrollOffset
          let y = Math.Max(0.0, off.Y + float64(delta))
          sd = float32(y - off.Y)
          output.ScrollOffset = Point{X: off.X, Y: y}
        }
        captureAnchor(n, output.AnchorKey, sd)
      }
      let sz = output.ContentSize
      if !validExtent(sz.Width) || !validExtent(sz.Height) {
        throw InvalidOperationException("Virtual content size must be finite and nonnegative")
      }
      pd.Extent = VirtualExtent(float32(sz.Width), float32(sz.Height))
      pd.Count = output.ItemCount
      pd.Owner = n
      if let s = output.ScrollOffset {
        if !Double.IsFinite(s.X) || !Double.IsFinite(s.Y) {
          throw InvalidOperationException("Virtual scroll offset must be finite")
        }
        let x = scrollOffset(n, s.X, sz.Width, viewport.Size.Width)
        let y = scrollOffset(n, s.Y, sz.Height, viewport.Size.Height)
        pd.Scroll = CoreSubTreePendingScroll(float32(x), float32(y),
          float32(Math.Max(0.0, float64(n.ScrollTargetX) + x - float64(n.ScrollX))),
          float32(Math.Max(0.0, float64(n.ScrollTargetY) + y - float64(n.ScrollY))))
      }
      ok = true
      return children
    } catch (_ Exception) {
      Cancel()
      rethrow
    } finally {
      sr.Exit(prevReads, ok)
      output.Bind(nil)
      viewport.Bind(prev)
      ContextEnvironment.Current = prevCtx
    }
  }

  private func validSize(v float64) float32 {
    if !validExtent(v) { throw InvalidOperationException("Virtual item size must be finite and nonnegative") }
    return float32(v)
  }

  internal func Add(item VirtualItem) {
    let key = item.Key
    let cellName = DeclaringCell?.GetType().Name ?? "<no Cell>"
    let stateName = pending?.GetType().Name
    if String.IsNullOrEmpty(key) {
      throw InvalidOperationException(
        "Missing virtual item key in ${cellName}.Build, ${stateName}.Realize item ${item.Index}: " +
        "assign a stable nonempty key to every VirtualItem (Goo best practices rule 10).")
    }
    var compType Type? = if let c = item.Content {
      c.Kind == BlobKind.Cell ? c.DeclaredCellType : c.GetType()
    } else { nil }
    if next.ContainsKey(key) {
      let ct = compType?.Name ?? next[key].ComponentType?.Name ?? "retained content"
      throw InvalidOperationException(
        "Duplicate virtual item key '$key' in ${cellName}.Build, ${stateName}.Realize item " +
        "${item.Index} ($ct): assign a stable unique key to each VirtualItem (Goo best practices rule 10).")
    }
    if !Double.IsFinite(item.X) || !Double.IsFinite(item.Y) {
      throw InvalidOperationException("Virtual item position must be finite")
    }
    let hasW = item.Width != nil
    let hasH = item.Height != nil
    let plW = if let w = item.Width { validSize(w) } else { 0.0F }
    let plH = if let h = item.Height { validSize(h) } else { 0.0F }
    var pl = VirtualPlacement(item.Index, float32(item.X), float32(item.Y),
      plW, plH, hasW, hasH, listItems, item.Content?.Key != nil)
    var marker VirtualRetainedBlob
    var sameA11y = false
    if mounted.TryGetValue(key, out var prev) {
      marker = prev.Marker
      sameA11y = prev.Placement.Item == pl.Item
      if !sameVirtualBox(prev.Placement, pl) { pd.Geo = true }
      if !sameVirtualSize(prev.Placement, pl) { pd.Size = true }
      if !sameA11y || prev.Placement.Index != pl.Index { pd.A11y = true }
      compType ??= prev.ComponentType
      if item.Content == nil { pl = pl with { ContentKeyed = prev.Placement.ContentKeyed } }
    } else {
      if item.Content == nil {
        throw InvalidOperationException(
          "Virtual item '$key' at index ${item.Index} in ${stateName}.Realize has no mounted content: " +
          "supply Content when the key is first realized.")
      }
      marker = VirtualRetainedBlob(key)
      pd.Geo = true
      pd.A11y = true
    }
    let slot = pendPlace.Count
    if slot >= placements.Count || !sameVirtualBox(placements[slot], pl) { pd.Geo = true }
    pendPlace.Add(pl)
    next.Add(key, VirtualEntry(marker, pl, compType))
    children.Add(if let c = item.Content { virtualWrapper(key, virtualItem(c, key), pl) }
      else if sameA11y { marker }
      else { virtualWrapper(key, pl.ContentKeyed ? marker : VirtualRetainedBlob.Unkeyed, pl) })
  }

  private func clearPending() {
    pd = VndPend{}
    next.Clear()
    children.Clear()
    pendPlace.Clear()
    pendAnchors.Clear()
  }

  internal func Commit() {
    guard let state = pending, let owner = pd.Owner else {
      throw InvalidOperationException("Virtual state was not prepared")
    }
    state.Commit()
    updateRecyclingLimit(owner)
    ctxDirty = ctxVersion != pd.CtxVer
    if !ctxDirty { ContextCause = LayoutCause.None }
    ctxReader?.Commit()
    if pd.Size {
      for i in 0 ... owner.Children.Count {
        let c = owner.Children[i]
        if let key = c.Key && mounted.TryGetValue(key, out var prev)
          && next.TryGetValue(key, out var curr) && !sameVirtualSize(prev.Placement, curr.Placement) {
          c.FlexMeasures.Clear()
          c.LogicalLayout.RectSynced = false
        }
      }
    }
    let countDiff = placements.Count != pendPlace.Count
    LastGeometryChanged = pd.Geo || countDiff
    LastAccessibilityChanged = pd.A11y || countDiff
    swap(&placements, &pendPlace)
    if LastGeometryChanged { FlexLayoutEngine.Invalidate(owner) }
    swap(&mounted, &next)
    extent = pd.Extent
    count = pd.Count
    if let s = pd.Scroll {
      owner.ScrollX = s.X
      owner.ScrollY = s.Y
      owner.ScrollTargetX = s.TargetX
      owner.ScrollTargetY = s.TargetY
    }
    anchorKey = pd.AnchorKey
    anchorScrollY = owner.ScrollY
    swap(&anchorNodes, &pendAnchors)
    if sc.Key != nil { sc.ReqOffset = Point{X: float64(owner.ScrollX), Y: float64(owner.ScrollY)} }
    let prev = current
    current = state
    pending = nil
    if let prepared = pd.Source { source = prepared }
    clearPending()
    if let p = prev && p != state { p.Dispose() }
  }

  internal func Cancel(preserveReads bool = false) {
    if pending != nil { clearRecycledRows() }
    if !preserveReads { ctxReader?.Cancel() }
    clearPending()
    guard let state = pending else { return }
    pending = nil
    state.Cancel()
    if state != current { state.Dispose() }
  }

  internal func Dispose() {
    clearRecycledRows()
    Cancel()
    ctxReader?.Dispose()
    ctxReader = nil
    stateReads?.Dispose()
    stateReads = nil
    Context = nil
    Owner = nil
    source = nil
    mounted.Clear()
    placements.Clear()
    LastGeometryChanged = false
    LastAccessibilityChanged = false
    anchorNodes.Clear()
    sc.Key = nil
    if let state = current {
      current = nil
      state.Dispose()
    }
  }
}

internal func validExtent(value float64) bool ->
  Double.IsFinite(value) && value >= 0.0 && value <= float64(Single.MaxValue)

internal func virtualWrapper(key string, child Blob, placement VirtualPlacement) Blob ->
  Container() {
    .Accessibility: placement.Item ? Virtualization.ListItemAccessibility : nil,
    .Key: key,
    child,
  }

internal func virtualGap(specific Length, fallback Length, basis float32) float32 {
  let active = specific.HasMagnitude ? specific : fallback
  return active.HasMagnitude
    ? (active.IsPercent ? basis * float32(active.Magnitude) / 100.0F : float32(active.Magnitude))
    : 0.0F
}

internal func sameVirtualSize(l VirtualPlacement, r VirtualPlacement) bool ->
  l.W == r.W && l.H == r.H && l.HasW == r.HasW && l.HasH == r.HasH

internal func sameVirtualBox(l VirtualPlacement, r VirtualPlacement) bool ->
  l.X == r.X && l.Y == r.Y && sameVirtualSize(l, r)

internal func virtualItem(item Blob, key string) Blob {
  item.Freeze()
  if let authored = item.Key && authored != key {
    throw InvalidOperationException(
      "Virtual item '$key' has ${item.GetType().Name} content keyed '$authored': " +
      "remove the content key or make it equal to the VirtualItem key.")
  }
  return item
}

internal class Virtualization {
  shared {
    internal var ActiveCount int32
    internal let ListItemAccessibility Accessibility = Accessibility{ Role: AccessibilityRole.ListItem }
    internal func State(n Node) VirtualNodeState? -> n.RetainedVirtualState
    internal func ContentExtent(n Node) VirtualExtent? -> State(n)?.Extent()

    internal func Configure(n Node) VirtualNodeState {
      if let state = State(n) { return state }
      let created = VirtualNodeState()
      n.RetainedVirtualState = created
      ActiveCount++
      return created
    }

    internal func Refresh(n Node, rec Reconciler) bool {
      guard let state = State(n) else { return false }
      if (rec.CauseFilter == LayoutCause.Environment && LayoutOrigin.IsApplication(state.ContextCause))
        || !state.NeedsRefresh(n) { return false }
      let prevCtx = rec.Context
      rec.Context = state.Context
      try {
        rec.diffChildren(n, state.PrepareRefresh(n))
        state.Commit()
        rec.MarkEffects(ReconcileEffects.Layout | ReconcileEffects.Paint)
        return true
      } catch (error Exception) {
        state.Cancel()
        state.Failed = rec.CatchContentError(n, state.Writer, error)
        if !state.Failed { rethrow }
        return false
      } finally { rec.Context = prevCtx }
    }

    internal func Position(n Node) int32? {
      if let key = n.Key, let owner = n.Parent, let state = State(owner)
        && state.TryGetItemPosition(key, true, out var pos) { return pos }
      guard let w = n.Parent, let key = w.Key, let owner = w.Parent,
        let state = State(owner) else { return nil }
      return if state.TryGetItemPosition(key, false, out var pos) { pos } else { nil }
    }

    internal func ItemCount(n Node) int32? {
      if let state = State(n) { return state.ItemCount() }
      guard let parent = n.Parent else { return nil }
      if let state = State(parent) && n.Key != nil { return state.ItemCount() }
      guard let key = parent.Key, let owner = parent.Parent, let state = State(owner) else { return nil }
      return if state.TryGetItemPosition(key, false, out _) { state.ItemCount() } else { nil }
    }

    internal func Dispose(n Node) {
      if let state = State(n) {
        n.RetainedVirtualState = nil
        if ActiveCount > 0 { ActiveCount-- }
        state.Dispose()
      }
    }
  }
}
