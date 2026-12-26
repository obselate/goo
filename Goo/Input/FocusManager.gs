package Goo

import System
import System.Collections.Generic

/// Configures one mounted focus scope. The root must be focusable for empty-scope fallback.
public struct FocusScopeOptions : IEquatable[FocusScopeOptions] {
  private var modal bool
  private var suppressRestoreFocus bool
  private var initialFocus ElementHandle?

  /// Initializes a nonmodal scope that restores focus on close.
  public init() { }

  /// Initializes a focus scope configuration.
  public init(modal bool, restoreFocus bool = true, initialFocus ElementHandle? = nil) {
    this.modal = modal
    suppressRestoreFocus = !restoreFocus
    this.initialFocus = initialFocus
  }

  /// Blocks input and accessibility outside the top scope while any modal registration is active.
  public prop Modal bool { get -> modal init -> modal = value }
  /// Restores prior eligible focus on close unless focus has explicitly moved outside. Defaults to true.
  public prop RestoreFocus bool { get -> !suppressRestoreFocus init -> suppressRestoreFocus = !value }
  /// Requests initial focus within the scope. Otherwise AutoFocus, the first tab stop, or the root is used.
  public prop InitialFocus ElementHandle? { get -> initialFocus init -> initialFocus = value }

  /// Reports whether these options equal another.
  public func Equals(other FocusScopeOptions) bool ->
    modal == other.modal && suppressRestoreFocus == other.suppressRestoreFocus
      && Object.ReferenceEquals(initialFocus, other.initialFocus)
  /// Reports whether these options equal another object.
  public override func Equals(obj object?) bool -> obj is FocusScopeOptions o && Equals(o)
  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(modal, suppressRestoreFocus, initialFocus)
}

/// Reports whether two focus scope options are equal.
public func (left FocusScopeOptions) operator == (right FocusScopeOptions) bool -> left.Equals(right)
/// Reports whether two focus scope options differ.
public func (left FocusScopeOptions) operator != (right FocusScopeOptions) bool -> !left.Equals(right)

/// Contains sequential keyboard focus until closed or its root becomes unavailable.
/// Nested scopes activate in opening order. Close or dispose on the owning window's UI thread.
public class FocusScope : IDisposable {
  private var stack FocusScopeStack?

  internal init(stack FocusScopeStack, order int32) {
    this.stack = stack
    Order = order
  }

  /// Gets this scope's opening order among overlapping scopes in this window.
  public prop Order int32 { get; }
  /// Reports whether the scope remains registered, including an inactive underlying layer.
  public prop IsActive bool { get -> stack != nil }
  /// Closes this scope using its configured focus restoration policy.
  public func Dispose() { stack?.Remove(this) }
  /// Closes this scope. A restoreFocus value wins over the configured policy.
  public func Close(restoreFocus bool? = nil) { stack?.Remove(this, restoreFocus) }
  internal func Closed() { stack = nil }
  internal func Update(options FocusScopeOptions) { stack?.Update(this, options) }
}

internal class FocusScopeEntry {
  internal var Scope FocusScope
  internal let RootMount NodeMount
  private var prevM NodeMount
  private let initM NodeMount
  internal prop Root Node? { get -> RootMount.Current }
  internal prop Previous Node? { get -> prevM.Current set -> prevM = NodeMount(value) }
  internal prop Initial Node? { get -> initM.Current }
  internal var Modal bool
  internal var Restore bool
  internal var Entered bool

  internal init(registration FocusScope, root Node, previous Node?, initial Node?,
    options FocusScopeOptions) {
    Scope = registration
    RootMount = NodeMount(root)
    prevM = NodeMount(previous)
    initM = NodeMount(initial)
    Modal = options.Modal
    Restore = options.RestoreFocus
  }
}

internal class FocusScopeStack(owner Window) {
  private let entries List[FocusScopeEntry] = List[FocusScopeEntry]()
  private var treeM NodeMount
  private var restoreM NodeMount
  private var restoreFromM NodeMount
  private var restorePending bool
  private var disposed bool
  private var nextOrder int32

  internal prop IsEmpty bool { get -> entries.Count == 0 && !restorePending }
  internal prop Top Node? { get -> entries.Count == 0 ? nil : entries[entries.Count - 1].Root }
  internal prop HasModal bool { get -> modalStart() >= 0 }
  internal func IsBound(root Node) bool -> treeM.Current == root
  internal func Allows(target Node) bool -> inModal(target, false)
  internal func Visible(target Node) bool -> inModal(target, true)

  internal func RetainsInteraction(root Node) bool {
    if FocusScopes.Contains(root, restoreM.Current) || FocusScopes.Contains(root, restoreFromM.Current) {
      return true
    }
    for e in entries {
      if FocusScopes.Contains(root, e.Root) || FocusScopes.Contains(root, e.Initial)
        || FocusScopes.Contains(root, e.Previous) { return true }
    }
    return false
  }

  private func inModal(target Node, allowAnc bool) bool {
    let start = modalStart()
    if start < 0 { return true }
    for i in start ... entries.Count {
      if let active = entries[i].Root && (FocusScopes.Contains(active, target)
        || (allowAnc && FocusScopes.Contains(target, active))) { return true }
    }
    return false
  }

  private func modalStart() int32 {
    for i in entries.Count ... 0 { if entries[i - 1].Root != nil && entries[i - 1].Modal { return i - 1 } }
    return -1
  }

  internal func Add(root Node, scopeRoot Node, previous Node?, options FocusScopeOptions) FocusScope {
    ObjectDisposedException.ThrowIf(disposed, "FocusScopeStack")
    if !scopeRoot.Focusable || !available(root, scopeRoot) {
      throw InvalidOperationException("A focus scope requires a visible, enabled, focusable mounted root")
    }
    for e in entries {
      if e.Root == scopeRoot { throw InvalidOperationException("This element already owns a focus scope") }
    }
    var initial Node?
    if let handle = options.InitialFocus {
      if let cand = handle.AttachedNodeFor(owner) && FocusScopes.Contains(scopeRoot, cand)
        && cand.Focusable && available(root, cand) { initial = cand }
      else {
        throw ArgumentException("InitialFocus must be an eligible mounted element within the scope", "options")
      }
    }
    if nextOrder == Int32.MaxValue { throw InvalidOperationException("Focus scope order exhausted") }
    let reg = FocusScope(this, ++nextOrder)
    entries.Add(FocusScopeEntry(reg, scopeRoot, previous, initial, options))
    scopeRoot.FocusScopeBoundary = true
    bind(root)
    owner.FocusScopeChanged()
    return reg
  }

  private func indexOf(reg FocusScope) int32 {
    for i in 0 ... entries.Count { if entries[i].Scope == reg { return i } }
    return -1
  }

  private func clearRestore() {
    restoreM = NodeMount{}
    restoreFromM = NodeMount{}
    restorePending = false
  }

  internal func Update(reg FocusScope, options FocusScopeOptions) {
    let i = indexOf(reg)
    if i < 0 { return }
    let e = entries[i]
    if e.Modal == options.Modal && e.Restore == options.RestoreFocus { return }
    e.Modal = options.Modal
    e.Restore = options.RestoreFocus
    owner.FocusScopeChanged()
  }

  internal func Remove(reg FocusScope, restoreFocus bool? = nil) {
    owner.RequireElementHandleThread("FocusScope.Dispose")
    let i = indexOf(reg)
    if i < 0 { return }
    if let restore = restoreFocus { entries[i].Restore = restore }
    removeAt(i)
    owner.FocusScopeChanged()
  }

  private func removeAt(index int32) {
    let entry = entries[index]
    let wasTop = index == entries.Count - 1
    if let root = entry.RootMount.Captured {
      for i in index + 1 ... entries.Count {
        if let prev = entries[i].Previous && FocusScopes.Contains(root, prev) {
          entries[i].Previous = entry.Restore ? entry.Previous : nil
        }
      }
      root.FocusScopeBoundary = false
    }
    entries.RemoveAt(index)
    entry.Scope.Closed()
    if wasTop {
      restoreM = NodeMount(entry.Restore ? entry.Previous : nil)
      restoreFromM = entry.RootMount
      restorePending = true
    }
    if entries.Count == 0 { bind(nil) }
  }

  private func eligible(root Node?, target Node?) bool ->
    root != nil && target != nil && target.Focusable && available(root, target) && canReceiveInput(target)

  internal func Refresh(root Node?, resolver Resolver, focus FocusManager) {
    for i in entries.Count ... 0 {
      if let r = root, let sr = entries[i - 1].Root && sr.Focusable && available(r, sr, true) { continue }
      removeAt(i - 1)
      owner.FocusScopeChanged()
    }
    bind(entries.Count == 0 ? nil : root)
    if !focus.NativeFocusAllowed || owner.IsInputBlocked { return }
    if restorePending {
      let (target, prevRoot, focused) = (restoreM.Current, restoreFromM.Captured, focus.FocusedNode())
      let movedOut = prevRoot != nil && eligible(root, focused) && !FocusScopes.Contains(prevRoot, focused)
      clearRestore()
      if !movedOut && eligible(root, target) { focus.SetFocus(resolver, target) }
    }
    if entries.Count == 0 { return }
    let active = entries[entries.Count - 1]
    guard let activeRoot = active.Root else { return }
    let focused = focus.FocusedNode()
    let keep = root != nil && focused != nil && active.Entered
      && available(root, focused) && canReceiveInput(focused) && Allows(focused)
    if !keep {
      let initial = !active.Entered ? active.Initial : nil
      active.Entered = true
      let next = initial != nil && available(activeRoot, initial) && initial.Focusable
        ? initial : focus.FirstScopeFocus(activeRoot)
      focus.SetFocus(resolver, next)
    }
  }

  internal func Dispose() {
    disposed = true
    for e in entries {
      if let root = e.RootMount.Captured { root.FocusScopeBoundary = false }
      e.Scope.Closed()
    }
    entries.Clear()
    clearRestore()
    bind(nil)
  }

  private func bind(root Node?) {
    if treeM.Captured == root { return }
    if let old = treeM.Captured { FocusScopes.Unbind(old) }
    treeM = NodeMount(root)
    if let cur = root { FocusScopes.Bind(cur, this) }
  }

  private func available(root Node, target Node, preserveClipped bool = false) bool {
    var cur Node? = target
    while let n = cur {
      if n.Retired || n.Disabled || n.PaintInputState != 0 || n.PortalPlacementHidden
        || (n.PortalAnchorClipped && !preserveClipped) { return false }
      if n == root { return true }
      cur = n.Parent
    }
    return false
  }
}

internal shared class FocusScopes {
  internal func Bind(root Node, stack FocusScopeStack) {
    root.FocusScopeStack = stack
    root.HasFocusScopes = true
  }
  internal func Unbind(root Node) {
    root.HasFocusScopes = false
    root.FocusScopeStack = nil
  }

  private func boundStack(root Node) FocusScopeStack? ->
    root.HasFocusScopes && root.FocusScopeStack?.IsBound(root) == true ? root.FocusScopeStack : nil
  internal func TraversalRoot(root Node) Node -> boundStack(root)?.Top ?? root
  internal func ModalRoot(root Node) Node? -> ModalStack(root)?.Top
  internal func ModalStack(root Node) FocusScopeStack? ->
    if let s = boundStack(root) && s.HasModal { s } else { nil }
  internal func Allows(root Node, target Node) bool -> boundStack(root)?.Allows(target) ?? true
  internal func Contains(root Node, target Node?) bool -> inputSubInTree(root, target, false, false)
}

internal shared class ContainerFocusScopes {
  internal func Configure(ownerSet HashSet[Node]?, n Node, options FocusScopeOptions?) bool {
    guard let opts = options else { return removeState(n) }
    if let st = n.ContainerFocusScopeState {
      let changed = st.Options != opts
      st.Options = opts
      if !Object.ReferenceEquals(st.OwnerSet, ownerSet) {
        st.OwnerSet?.Remove(n)
        st.OwnerSet = ownerSet
        ownerSet?.Add(n)
      }
      if changed { st.Scope?.Update(opts) }
      return changed
    }
    n.ContainerFocusScopeState = NodeContainerFocusScopeState{ Options: opts, OwnerSet: ownerSet }
    ownerSet?.Add(n)
    return true
  }

  internal func Remove(n Node) { let _ = removeState(n) }

  private func removeState(n Node) bool {
    guard let s = n.ContainerFocusScopeState else { return false }
    s.Scope?.Dispose()
    s.OwnerSet?.Remove(n)
    s.Scope = nil
    s.OwnerSet = nil
    n.ContainerFocusScopeState = nil
    return true
  }

  internal func Sync(owner Window, activeNodes HashSet[Node], tree Node,
    beginScope Func[Window, Node, Node, FocusScopeOptions, FocusScope]) {
    if activeNodes.Count == 0 { return }
    let snap = List[Node](activeNodes.Count)
    for n in activeNodes { snap.Add(n) }
    var stale List[Node]?
    for n in snap {
      guard let st = n.ContainerFocusScopeState && !n.Retired else {
        if let s = n.ContainerFocusScopeState {
          s.Scope?.Dispose()
          s.Scope = nil
          s.OwnerSet = nil
        }
        (stale ??= List[Node]()).Add(n)
        continue
      }
      if !FocusScopes.Contains(tree, n) { continue }
      if st.Scope?.IsActive != true { st.Scope = nil }
      if st.Scope == nil && n.Focusable && canReceiveInput(n) {
        st.Scope = beginScope(owner, tree, n, st.Options)
      }
    }
    if let list = stale { for n in list { let _ = activeNodes.Remove(n) } }
  }
}

internal class FocusManager {
  private var focusedM NodeMount
  private var projectedM NodeMount
  private var restoreM NodeMount
  private var restoring bool
  private let autoFocus List[NodeMount] = List[NodeMount]()
  private let control InputDispatchControl = InputDispatchControl()
  private var dispatchGen int64
  private var changeGen int64
  private var nativeFocusAllowed bool = true
  private var keyboardModality bool
  internal var DirectionalFocusEnabled bool

  internal var BeforeBlur Action[Node]?
  internal var AfterFocus Action[Node]?
  internal var Changed Action?

  internal func FocusedNode() Node? -> focusedM.Current
  internal func RetainsInteraction(root Node) bool ->
    FocusScopes.Contains(root, focusedM.Current) || FocusScopes.Contains(root, projectedM.Current)
  internal prop Generation int64 { get -> changeGen }
  internal prop NativeFocusAllowed bool { get -> nativeFocusAllowed }
  internal prop Restoring bool { get -> restoring }
  internal func CanFocus(n Node) bool -> !n.Retired && n.Focusable && canReceiveInput(n)

  internal func SetNativeFocus(value bool) {
    if !value { if let cur = focusedM.Current { restoreM = NodeMount(cur) } }
    nativeFocusAllowed = value
    Changed?.Invoke()
  }

  internal func RequestAutoFocus(n Node) { autoFocus.Add(NodeMount(n)) }

  private func takeAutoFocus(scopeRoot Node) Node? {
    var found Node?
    for m in autoFocus {
      if let t = m.Current && found == nil && CanFocus(t) && containsPath(scopeRoot, t) { found = t }
    }
    autoFocus.Clear()
    return found
  }

  internal func AfterTreeUpdated(root Node?, resolver Resolver) {
    guard let tree = root else {
      SetFocus(resolver, nil)
      return
    }
    if let cur = focusedM.Captured && (!CanFocus(cur) || !containsPath(tree, cur)) { SetFocus(resolver, nil) }
    if nativeFocusAllowed {
      let restore = restoreM.Current
      restoreM = NodeMount{}
      let scopeRoot = FocusScopes.TraversalRoot(tree)
      if let t = restore && focusedM.Current == nil && CanFocus(t) && containsPath(scopeRoot, t) {
        restoring = true
        try { SetFocus(resolver, t) } finally { restoring = false }
      }
      if autoFocus.Count > 0 {
        if let t = takeAutoFocus(scopeRoot) && focusedM.Current == nil { SetFocus(resolver, t) }
      }
    }
    RefreshProjection(resolver)
  }

  internal func SetFocus(resolver Resolver, target Node?) {
    let nextTarget = target != nil && CanFocus(target) ? target : nil
    let (prevM, prev) = (focusedM, focusedM.Captured)
    if nextTarget != nil { nativeFocusAllowed = true }
    if nativeFocusAllowed && !restoring { restoreM = NodeMount{} }
    if nextTarget == prev { return }
    let nextM = NodeMount(nextTarget)
    let gen = ++changeGen
    focusedM = nextM
    if let old = prev {
      old.Focused = false
      old.FocusVisible = false
      if old.FocusedTextLink != -1 {
        old.FocusedTextLink = -1
        old.BumpScenePaintVersion()
      }
      resolver.Invalidate(old, false)
    }
    if let next = nextTarget {
      next.Focused = true
      next.FocusVisible = keyboardModality || inputSubIsTextKind(next)
      resolver.Invalidate(next, false)
    }
    RefreshProjection(resolver)
    var err Exception?
    if let old = prevM.Captured { err = inputSubTry(err, () -> { BeforeBlur?.Invoke(old) }) }
    if changeGen == gen {
      if let next = nextM.Current { err = inputSubTry(err, () -> { AfterFocus?.Invoke(next) }) }
    }
    err = inputSubTry(err, () -> { Changed?.Invoke() })
    if changeGen == gen {
      if let old = prevM.Captured { err = inputSubTry(err, () -> dispatchFocus(old, false)) }
    }
    if changeGen == gen {
      if let next = nextM.Current { err = inputSubTry(err, () -> dispatchFocus(next, true)) }
    }
    inputSubThrow(err)
  }

  internal func SetKeyboardModality(resolver Resolver, value bool) {
    if keyboardModality == value { return }
    keyboardModality = value
    if let n = focusedM.Current {
      let vis = value || inputSubIsTextKind(n)
      if n.FocusVisible != vis {
        n.FocusVisible = vis
        resolver.Invalidate(n, false)
      }
    }
    RefreshProjection(resolver)
  }

  private func projectionTarget() Node? {
    guard let owner = focusedM.Current, let handle = InputCallbacks.FocusTarget(owner),
      let n = handle.AttachedNode() && owner.FocusVisible && !owner.Retired else { return nil }
    return !n.Retired && ElementHandles.Owns(n, handle) && canReceiveInput(n)
      && FocusScopes.Contains(owner, n.Parent) ? n : nil
  }

  internal func RefreshProjection(resolver Resolver) bool {
    let target = projectionTarget()
    if target == projectedM.Captured { return false }
    if let old = projectedM.Captured {
      if !old.Focused { old.FocusVisible = false }
      if !old.Retired { resolver.Invalidate(old, false) }
    }
    projectedM = NodeMount(target)
    if let next = target {
      next.FocusVisible = true
      resolver.Invalidate(next, false)
    }
    return true
  }

  private func focusAndReveal(resolver Resolver, target Node, forward bool) bool {
    let (before, mount) = (changeGen, NodeMount(target))
    SetFocus(resolver, target)
    if let n = mount.Current && focusedM.Current == n {
      if let links = n.TextLinks && links.Length > 0 {
        n.FocusedTextLink = forward ? 0 : links.Length - 1
        n.BumpScenePaintVersion()
      }
      let immediateScroll = resolver.Owner?.SmoothScrollingInternal == false
        || resolver.Owner?.preferences.ReducedMotion == true
      let _ = ScrollState.IntoView(n, immediate: immediateScroll)
    }
    return changeGen != before
  }

  internal func MoveFocus(root Node?, resolver Resolver, forward bool) bool {
    guard let tree = root else { return false }
    if let cur = focusedM.Current, let links = cur.TextLinks && links.Length > 0 {
      let nextLink = forward ? cur.FocusedTextLink + 1
        : cur.FocusedTextLink < 0 ? links.Length - 1 : cur.FocusedTextLink - 1
      if nextLink >= 0 && nextLink < links.Length {
        cur.FocusedTextLink = nextLink
        cur.FocusVisible = true
        cur.BumpScenePaintVersion()
        resolver.Invalidate(cur, false)
        changeGen++
        Changed?.Invoke()
        return true
      }
      cur.FocusedTextLink = -1
      cur.BumpScenePaintVersion()
    }
    let order = List[Node]()
    let scopeRoot = FocusScopes.TraversalRoot(tree)
    collectFocusables(scopeRoot, order)
    if order.Count == 0 {
      return scopeRoot.FocusScopeBoundary && CanFocus(scopeRoot) && focusAndReveal(resolver, scopeRoot, forward)
    }
    let curIdx = focusedM.Current != nil ? order.IndexOf(focusedM.Current!!) : -1
    let next = curIdx < 0 ? (forward ? 0 : order.Count - 1)
      : ((curIdx + (forward ? 1 : -1)) % order.Count + order.Count) % order.Count
    return focusAndReveal(resolver, order[next], forward)
  }

  internal func MoveFocus(root Node?, resolver Resolver, direction FocusDirection) bool {
    DirectionalFocus.ValidateDirection(direction)
    guard let tree = root else { return false }
    let scopeRoot = FocusScopes.TraversalRoot(tree)
    let cur = focusedM.Current
    let forward = direction == FocusDirection.Down || direction == FocusDirection.Right
    let candidates = List[Node]()
    collectFocusables(scopeRoot, candidates)
    if cur == nil || !FocusScopes.Contains(scopeRoot, cur) || !CanFocus(cur) {
      let auto = findAutoFocus(scopeRoot)
      let first = auto ?? DirectionalFocus.FindInitial(candidates) ?? scopeRoot
      return CanFocus(first) && focusAndReveal(resolver, first, forward)
    }
    if let overridden = DirectionalFocus.ResolveOverride(cur, scopeRoot, direction, CanFocus) {
      return focusAndReveal(resolver, overridden, forward)
    }
    if let next = DirectionalFocus.FindNext(cur, candidates, direction) {
      return focusAndReveal(resolver, next, forward)
    }
    return false
  }

  internal func Dispose() {
    let prev = focusedM
    if let cur = focusedM.Captured {
      BeforeBlur?.Invoke(cur)
      if let n = prev.Captured {
        n.Focused = false
        n.FocusVisible = false
      }
    }
    if let cur = projectedM.Captured { cur.FocusVisible = false }
    projectedM = NodeMount{}
    focusedM = NodeMount{}
    restoreM = NodeMount{}
    restoring = false
    nativeFocusAllowed = false
    Changed?.Invoke()
    BeforeBlur = nil
    AfterFocus = nil
    Changed = nil
  }

  private func findAutoFocus(n Node) Node? {
    if !n.HasAutoFocusSubtree || n.Retired || n.PaintInputHidden || n.Disabled { return nil }
    if n.AutoFocus && n.Focusable { return n }
    var anyHint = false
    for child in n.Children {
      if let found = findAutoFocus(child) { return found }
      if child.HasAutoFocusSubtree { anyHint = true }
    }
    if !n.AutoFocus && !anyHint { n.HasAutoFocusSubtree = false }
    return nil
  }

  internal func FirstScopeFocus(root Node) Node {
    if let auto = findAutoFocus(root) { return auto }
    let order = List[Node]()
    collectFocusables(root, order)
    let _ = order.Remove(root)
    return order.Count == 0 ? root : order[0]
  }

  private func collectFocusables(n Node, sink List[Node]) {
    if n.Retired || n.PaintInputHidden || n.Disabled { return }
    if n.Focusable && n.TabStop { sink.Add(n) }
    for child in n.Children { collectFocusables(child, sink) }
  }

  private func dispatchFocus(target Node, received bool) {
    let gen = ++dispatchGen
    control.Begin(gen)
    try {
      var cur = NodeMount(target)
      while let n = received ? cur.Current : cur.Captured {
        let parent = NodeMount(n.Parent)
        if let cb = received ? InputCallbacks.Focus(n) : InputCallbacks.Blur(n) {
          CallbackDispatch.Invoke(cb, FocusEvent{ Control: control, Generation: gen },
            CellOwnership.ForCallback(n))
        }
        if cur.Captured == nil || control.PropagationStopped || n.FocusScopeBoundary { break }
        cur = parent
      }
    } finally { control.Finish(gen) }
  }
}
