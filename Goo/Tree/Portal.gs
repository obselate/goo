package Goo

import System
import System.Collections
import System.Collections.Generic
import System.Runtime.CompilerServices

/// Specifies the preferred side and alignment of an anchored Portal before
/// automatic edge flipping and viewport containment.
public enum PortalPlacement {
  BottomStart;
  Bottom;
  BottomEnd;
  TopStart;
  Top;
  TopEnd;
  RightStart;
  Right;
  RightEnd;
  LeftStart;
  Left;
  LeftEnd;
}

internal func validPortalPlacement(value PortalPlacement) bool ->
  int32(value) >= 0 && int32(value) <= int32(PortalPlacement.LeftEnd)

/// Presents a logical child subtree in the window overlay while retaining declaration-site ownership.
public class Portal : Element, IEnumerable[Blob] {
  private var anchor ElementHandle?
  private var placement PortalPlacement?
  private var anchorRect ElementRect?
  private var collisionBounds ElementRect?
  private var hideWhenClipped bool
  private var focusScope FocusScopeOptions?
  private var onDismiss Action[PopupDismissReason]?

  internal override func coreBlob() { }

  /// Gets or sets the child list. An assigned list is read once.
  public prop Children IList[Blob] { get -> GetChildren() set -> SetChildren(value) }
  /// Gets or sets the optional retained measure/arrange policy. Nil uses flex layout.
  public prop Layout LayoutAlgorithm? { get -> elLayout set -> elLayout = value }
  /// Overrides whether this portal participates in pointer hit testing.
  public prop HitTestSelf bool { get -> AuthoredHitTestSelf set -> AuthoredHitTestSelf = value }

  /// Gets or sets the gap between rows and columns.
  public prop Gap Length? { get -> elGap set -> elGap = value }
  /// Gets or sets the gap between rows.
  public prop RowGap Length? { get -> elRowGap set -> elRowGap = value }
  /// Gets or sets the gap between columns.
  public prop ColumnGap Length? { get -> elColGap set -> elColGap = value }
  /// Gets or sets the main-axis direction.
  public prop FlexDirection FlexDirection? { get -> elFlexDir set -> elFlexDir = value }
  /// Gets or sets whether items wrap onto multiple lines.
  public prop FlexWrap FlexWrap? { get -> elFlexWrap set -> elFlexWrap = value }
  /// Gets or sets main-axis item distribution.
  public prop JustifyContent JustifyContent? { get -> elJustify set -> elJustify = value }
  /// Gets or sets cross-axis alignment for child items.
  public prop AlignItems AlignItems? { get -> elAlignItems set -> elAlignItems = value }
  /// Gets or sets cross-axis line distribution.
  public prop AlignContent AlignContent? { get -> elAlignContent set -> elAlignContent = value }
  /// Gets or sets scrollbar presentation on both axes.
  public prop Scrollbar Scrollbar? { get -> elScroll set -> elScroll = value }
  /// Gets or sets horizontal scrollbar presentation.
  public prop ScrollbarX Scrollbar? { get -> elScrollX set -> elScrollX = value }
  /// Gets or sets vertical scrollbar presentation.
  public prop ScrollbarY Scrollbar? { get -> elScrollY set -> elScrollY = value }
  /// Gets or sets the full-window scrim color for Portal.
  public prop Scrim Color? { get -> getColor(StyleField.Scrim) set -> setColor(StyleField.Scrim, value) }

  /// Gets or sets the mounted anchor handle.
  public prop Anchor ElementHandle? { get -> anchor set -> setMut(&anchor, value) }
  /// Gets or sets the preferred side and alignment. Defaults to BottomStart. Needs an Anchor.
  public prop Placement PortalPlacement { get -> placement ?? PortalPlacement.BottomStart set -> setMut(&placement, value) }
  internal prop NeedsAnchor bool {
    get -> placement != nil || anchorRect != nil || collisionBounds != nil || hideWhenClipped
  }
  /// Gets or sets a rectangle within Anchor's local border-box coordinates. Needs an Anchor.
  public prop AnchorRect ElementRect? { get -> anchorRect set -> setMut(&anchorRect, value) }
  /// Gets or sets collision bounds in window logical coordinates. Needs an Anchor.
  public prop CollisionBounds ElementRect? { get -> collisionBounds set -> setMut(&collisionBounds, value) }
  /// Gets or sets whether presentation hides when AnchorRect is fully clipped by the anchor's ancestors. Needs an Anchor.
  public prop HideWhenAnchorClipped bool { get -> hideWhenClipped set -> setMut(&hideWhenClipped, value) }
  /// Gets or sets the focus scope options.
  public prop FocusScope FocusScopeOptions? { get -> focusScope set -> setMut(&focusScope, value) }
  /// Gets or sets the dismiss callback for Escape or outside presses.
  public prop OnDismiss Action[PopupDismissReason]? { get -> onDismiss set -> setMut(&onDismiss, value) }

  /// Initializes an empty portal.
  public init() : base(BlobKind.Portal) { }

  /// Initializes a portal with ordered children.
  /// @param children The ordered child blobs.
  public init(@ParamCollection children ReadOnlySpan[Blob]) : base(BlobKind.Portal) {
    SetChildrenSpan(children)
  }

  /// Initializes a portal with ordered children.
  /// @param children The ordered child blobs.
  public init(children ...Blob) : base(BlobKind.Portal) {
    if !Object.ReferenceEquals(children, nil) { SetChildrenSpan(children.AsSpan()) }
  }

  /// Adds a child to the end of the ordered child collection.
  public func Add(child Blob) { Children.Add(child) }

  /// Returns a value-type enumerator over the ordered children.
  public func GetEnumerator() ArraySegment[Blob].Enumerator -> GetChildEnumerator()
  func (IEnumerable[Blob]) GetEnumerator() IEnumerator[Blob] -> GetChildEnumerator()
  func (IEnumerable) GetEnumerator() IEnumerator -> GetChildEnumerator()
}

internal class PortalPlacementBounds {
  internal var AnchorRect ElementRect?
  internal var CollisionBounds ElementRect?
  internal var HideWhenAnchorClipped bool
}

internal class Portals {
  shared {
    internal let DefaultScopeOptions FocusScopeOptions = FocusScopeOptions()

    internal func State(n Node) PortalState? -> n.po?.State

    internal func Configure(n Node, options FocusScopeOptions?, dismiss Action[PopupDismissReason]?,
      scrim Node?) {
      if options == nil && dismiss == nil && scrim == nil && n.po?.State == nil { return }
      let state = n.ensurePortalState().State ??= PortalState()
      if let value = options { state.Scope?.Update(value) }
      else {
        state.Scope?.Dispose()
        state.Scope = nil
      }
      state.Options = options
      state.Dismiss = dismiss
      if state.Scrim != scrim {
        if let old = state.Scrim { NodeLifecycle.DisposeTree(old) }
        state.Scrim = scrim
      }
      if options == nil && dismiss == nil && scrim == nil {
        if let p = n.po { p.State = nil }
      }
    }

    internal func SyncScrim(n Node, color Color?, modal bool, context ContextFrame?) ReconcileEffects {
      var state = n.po?.State
      let existing = state?.Scrim
      if color == nil && !modal {
        guard let old = existing else { return ReconcileEffects.None }
        NodeLifecycle.DisposeTree(old)
        if let st = state {
          st.Scrim = nil
          if st.Options == nil && st.Dismiss == nil { if let p = n.po { p.State = nil } }
        }
        return ReconcileEffects.Structure | ReconcileEffects.Layout | ReconcileEffects.Paint | ReconcileEffects.Input
      }
      let targetColor = color ?? Color.Transparent
      if let scrim = existing {
        var eff = ReconcileEffects.None
        if context != nil { scrim.Context = context }
        if !scrim.BackgroundColor.ContentEquals(targetColor) {
          scrim.BackgroundColor = targetColor
          scrim.BumpScenePaintVersion()
          eff = eff | ReconcileEffects.Paint
        }
        if scrim.ZIndex != n.ZIndex {
          scrim.ZIndex = n.ZIndex
          eff = eff | ReconcileEffects.Layout | ReconcileEffects.Paint | ReconcileEffects.Input
        }
        return eff
      }
      state ??= PortalState()
      n.ensurePortalState().State = state
      let pct = NodeLength{ Unit: LengthUnit.Percent, Value: 100.0F }
      state.Scrim = Node{
        Kind: NodeKind.Container, IsPortal: true, HitTestSelf: true, Focusable: false, TabStop: false,
        Width: pct, Height: pct, BackgroundColor: targetColor, ZIndex: n.ZIndex, Context: context ?? n.Context,
      }
      return ReconcileEffects.Structure | ReconcileEffects.Layout | ReconcileEffects.Paint | ReconcileEffects.Input | ReconcileEffects.Accessibility
    }

    internal func HasDismissible(root Node?) bool {
      guard let tree = root, let overlay = Overlay(tree) else { return false }
      let children = Stacking.Children(overlay)
      var i = children.Count - 1
      while i >= 0 {
        let portal = children[i--]
        guard let state = State(portal) else { continue }
        if !Presented(portal, true) || !FocusScopes.Allows(tree, portal) { continue }
        if state.Dismiss != nil { return true }
        if state.Options?.Modal == true { return false }
      }
      return false
    }

    internal func Dismiss(root Node?, reason PopupDismissReason, x float32 = 0.0F, y float32 = 0.0F) bool {
      guard let tree = root, let overlay = Overlay(tree) else { return false }
      let target = reason == PopupDismissReason.OutsideInteraction ? hitTopmost(tree, x, y) : nil
      let children = Stacking.Children(overlay)
      var i = children.Count - 1
      while i >= 0 {
        let portal = children[i--]
        guard let state = State(portal) else { continue }
        if !Presented(portal, true) || !FocusScopes.Allows(tree, portal) { continue }
        if reason == PopupDismissReason.OutsideInteraction && target != state.Scrim
          && FocusScopes.Contains(portal, target) { return false }
        guard let dismiss = state.Dismiss else {
          if state.Options?.Modal == true { return false }
          continue
        }
        CallbackDispatch.Invoke(dismiss, reason, CellOwnership.ForCallback(portal))
        return true
      }
      return false
    }

    internal func Remove(n Node) {
      guard let p = n.po else { return }
      p.OverlayRoot = nil
      p.Overlay = nil
      p.SourceRoot = nil
      if let state = p.State {
        state.Scope?.Dispose()
        if let scrim = state.Scrim { NodeLifecycle.DisposeTree(scrim) }
        p.State = nil
      }
    }

    internal func Sync(root Node?, overlayRoot Node, extraPortal Node? = nil) {
      if let p = overlayRoot.po, let source = p.SourceRoot {
        if let sp = source.po { sp.Overlay = nil }
        p.SourceRoot = nil
      }
      for i in 0 ... overlayRoot.Children.Count {
        if let cp = overlayRoot.Children[i].po { cp.OverlayRoot = nil }
      }
      overlayRoot.ClearChildren()
      if let current = root {
        current.ensurePortalState().Overlay = overlayRoot
        overlayRoot.ensurePortalState().SourceRoot = current
        Collect(current, overlayRoot)
      }
      if let extra = extraPortal {
        overlayRoot.AddChild(extra)
        extra.ensurePortalState().OverlayRoot = overlayRoot
      }
      Stacking.InvalidateStructure(overlayRoot)
    }

    private func Collect(node Node, overlayRoot Node) {
      if node.IsPortal {
        if let scrim = State(node)?.Scrim {
          scrim.Parent = node
          scrim.ZIndex = node.ZIndex
          overlayRoot.AddChild(scrim)
        }
        overlayRoot.AddChild(node)
        node.ensurePortalState().OverlayRoot = overlayRoot
      }
      for i in 0 ... node.Children.Count { Collect(node.Children[i], overlayRoot) }
    }

    internal func InvalidateStacking(node Node) {
      if let root = node.po?.OverlayRoot { Stacking.InvalidateStructure(root) }
    }

    internal func Overlay(root Node) Node? -> root.po?.Overlay

    internal func Presented(node Node, requireEnabled bool = false) bool {
      var cur = node
      while true {
        if cur.Retired || cur.PaintInputHidden || requireEnabled && cur.Disabled { return false }
        guard let p = cur.Parent else { return true }
        cur = p
      }
    }

    internal func SourceChildCount(node Node) int32 {
      var count int32
      for i in 0 ... node.Children.Count { if !node.Children[i].IsPortal { count++ } }
      return count
    }
  }
}

internal class PortalState {
  internal var Options FocusScopeOptions?
  internal var Scope FocusScope?
  internal var Dismiss Action[PopupDismissReason]?
  internal var Scrim Node?
}
