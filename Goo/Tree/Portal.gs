package Goo

import System
import System.Collections.Generic
import System.Runtime.CompilerServices

/// Specifies the preferred side and alignment of an anchored Portal before
/// automatic edge flipping and viewport containment.
public enum PortalPlacement {
  /// Places the Portal below its anchor and aligns their inline-start edges.
  BottomStart;
  /// Places the Portal below its anchor and centers it horizontally.
  Bottom;
  /// Places the Portal below its anchor and aligns their inline-end edges.
  BottomEnd;
  /// Places the Portal above its anchor and aligns their inline-start edges.
  TopStart;
  /// Places the Portal above its anchor and centers it horizontally.
  Top;
  /// Places the Portal above its anchor and aligns their inline-end edges.
  TopEnd;
  /// Places the Portal to the right of its anchor and aligns their top edges.
  RightStart;
  /// Places the Portal to the right of its anchor and centers it vertically.
  Right;
  /// Places the Portal to the right of its anchor and aligns their bottom edges.
  RightEnd;
  /// Places the Portal to the left of its anchor and aligns their top edges.
  LeftStart;
  /// Places the Portal to the left of its anchor and centers it vertically.
  Left;
  /// Places the Portal to the left of its anchor and aligns their bottom edges.
  LeftEnd
}

internal func validPortalPlacement(value PortalPlacement) bool {
  let ordinal = int32(value)
  return ordinal >= 0 && ordinal <= int32(PortalPlacement.LeftEnd)
}

/// Presents a logical child subtree in the window overlay while retaining declaration-site ownership.
public class Portal : Blob {
  private var declarationAnchor ElementHandle?
  private var declarationPlacement PortalPlacement
  private var declarationAnchorRect ElementRect?
  private var declarationCollisionBounds ElementRect?
  private var declarationHideWhenAnchorClipped bool
  private var declarationFocusScope FocusScopeOptions?
  private var declarationOnDismiss ((PopupDismissReason) -> void)?

  internal override func coreBlob() {
  }

  /// Gets the mutable child list. Read-only lists supplied during initialization are copied.
  /// Siblings can mix keyed and unkeyed entries. Keyed children match by key; unkeyed children match only at the same absolute sibling index.
  public prop Children IList[Blob] {
    get -> GetChildren()
    set -> SetChildren(value)
  }

  /// Gets the mounted anchor handle. Invalid anchor relationships suppress presentation.
  public prop Anchor ElementHandle? {
    get -> declarationAnchor
    set {
      CheckMutable()
      declarationAnchor = value
    }
  }

  /// Gets the preferred side and alignment. Defaults to BottomStart. Placement flips and clamps to collision bounds.
  public prop Placement PortalPlacement {
    get -> declarationPlacement
    set {
      CheckMutable()
      declarationPlacement = value
    }
  }

  /// Gets a rectangle within Anchor's local border-box coordinates.
  /// Nil uses the whole border box. Values must be finite and dimensions nonnegative.
  public prop AnchorRect ElementRect? {
    get -> declarationAnchorRect
    set {
      CheckMutable()
      declarationAnchorRect = value
    }
  }

  /// Gets collision bounds in window logical coordinates. Nil uses the viewport. Values are finite and sizes nonnegative.
  public prop CollisionBounds ElementRect? {
    get -> declarationCollisionBounds
    set {
      CheckMutable()
      declarationCollisionBounds = value
    }
  }

  /// Hides presentation when AnchorRect is fully clipped by the anchor's ancestors. Content stays mounted. Defaults to false.
  public prop HideWhenAnchorClipped bool {
    get -> declarationHideWhenAnchorClipped
    set {
      CheckMutable()
      declarationHideWhenAnchorClipped = value
    }
  }

  /// Gets the focus scope options. OnDismiss alone opens a nonmodal scope with default options.
  public prop FocusScope FocusScopeOptions? {
    get -> declarationFocusScope
    set {
      CheckMutable()
      declarationFocusScope = value
    }
  }

  /// Handles Escape outside composition and presses outside the content. Remove the Portal to close it.
  public prop OnDismiss ((PopupDismissReason) -> void)? {
    get -> declarationOnDismiss
    set {
      CheckMutable()
      declarationOnDismiss = value
    }
  }

  /// Initializes an empty child collection.
  public init() : base(BlobKind.Portal) { }

  /// Adds a child for mixed composite initialization. Siblings can mix keyed and unkeyed entries.
  /// Keyed children match by key; unkeyed children match only at the same absolute sibling index.
  /// @param child The child to add.
  public func Add(child Blob) {
    Children.Add(child)
  }
}

internal class PortalPlacementBounds {
  internal var AnchorRect ElementRect?
  internal var CollisionBounds ElementRect?
  internal var HideWhenAnchorClipped bool
}

internal class Portals {
  shared {
    internal let DefaultScopeOptions FocusScopeOptions = FocusScopeOptions()

    internal func State(n Node) PortalState? -> n.PortalRuntimeState

    internal func Configure(n Node, options FocusScopeOptions?, dismiss ((PopupDismissReason) -> void)?,
      scrim Node?) {
      if options == nil && dismiss == nil && scrim == nil && n.PortalRuntimeState == nil { return }
      var state = n.PortalRuntimeState
      if state == nil {
        state = PortalState()
        n.PortalRuntimeState = state
      }
      if let value = options {
        state.Scope?.Update(value)
      } else {
        state.Scope?.Dispose()
        state.Scope = nil
      }
      state.Options = options
      state.Dismiss = dismiss
      if state.Scrim != scrim {
        if let old = state.Scrim { NodeLifecycle.DisposeTree(old) }
        state.Scrim = scrim
      }
      if options == nil && dismiss == nil && scrim == nil { n.PortalRuntimeState = nil }
    }

    internal func SyncScrim(n Node, color Color?, modal bool, context ContextFrame?) ReconcileEffects {
      let needsScrim = color != nil || modal
      var state = n.PortalRuntimeState
      let existing = state?.Scrim
      if !needsScrim {
        guard let old = existing else { return ReconcileEffects.None }
        NodeLifecycle.DisposeTree(old)
        state!!.Scrim = nil
        if state!!.Options == nil && state!!.Dismiss == nil { n.PortalRuntimeState = nil }
        return ReconcileEffects.Structure | ReconcileEffects.Layout | ReconcileEffects.Paint | ReconcileEffects.Input
      }
      let targetColor = color ?? Color.Transparent
      if let scrim = existing {
        var eff = ReconcileEffects.None
        if context != nil { scrim.Context = context }
        if scrim.BackgroundColor != targetColor {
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
      if state == nil {
        state = PortalState()
        n.PortalRuntimeState = state
      }
      let created = Node{ Kind: NodeKind.Container, IsPortal: true, HitTestSelf: true, Focusable: false, TabStop: false }
      created.Width = NodeLength{ Unit: LengthUnit.Percent, Value: 100.0F }
      created.Height = NodeLength{ Unit: LengthUnit.Percent, Value: 100.0F }
      created.BackgroundColor = targetColor
      created.ZIndex = n.ZIndex
      created.Context = context ?? n.Context
      state.Scrim = created
      return ReconcileEffects.Structure | ReconcileEffects.Layout | ReconcileEffects.Paint
        | ReconcileEffects.Input | ReconcileEffects.Accessibility
    }

    internal func Dismiss(root Node?, reason PopupDismissReason, x float32 = 0.0F, y float32 = 0.0F) bool {
      guard let tree = root, let overlay = Overlay(tree) else { return false }
      let target = reason == PopupDismissReason.OutsideInteraction ? hitTopmost(tree, x, y) : nil
      let children = Stacking.Children(overlay)
      for var i = children.Count - 1; i >= 0; i-- {
        let portal = children[i]
        guard let state = State(portal) else { continue }
        if !Presented(portal, true) || !FocusScopes.Allows(tree, portal) { continue }
        if reason == PopupDismissReason.OutsideInteraction && target != state.Scrim
          && FocusScopes.Contains(portal, target) { return false }
        guard let callback = state.Dismiss else {
          if state.Options?.Modal == true { return false }
          continue
        }
        let owner = CellOwnership.ForCallback(portal)
        let previous = owner?.BeginCallback()
        try { callback(reason) }
        finally { owner?.EndCallback(previous) }
        return true
      }
      return false
    }

    internal func Remove(n Node) {
      if !n.HasPortalState { return }
      n.PortalOverlayRoot = nil
      n.PortalOverlay = nil
      n.PortalSourceRoot = nil
      if let state = n.PortalRuntimeState {
        state.Scope?.Dispose()
        if let scrim = state.Scrim { NodeLifecycle.DisposeTree(scrim) }
        n.PortalRuntimeState = nil
      }
    }

    internal func Sync(root Node?, overlayRoot Node, extraPortal Node? = nil) {
      if let source = overlayRoot.PortalSourceRoot {
        source.PortalOverlay = nil
        overlayRoot.PortalSourceRoot = nil
      }
      for i in 0 ... overlayRoot.Children.Count {
        overlayRoot.Children[i].PortalOverlayRoot = nil
      }
      overlayRoot.ClearChildren()
      if let current = root {
        current.PortalOverlay = overlayRoot
        overlayRoot.PortalSourceRoot = current
        Collect(current, overlayRoot)
      }
      if let extra = extraPortal {
        overlayRoot.AddChild(extra)
        extra.PortalOverlayRoot = overlayRoot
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
        node.PortalOverlayRoot = overlayRoot
      }
      for i in 0 ... node.Children.Count {
        Collect(node.Children[i], overlayRoot)
      }
    }

    internal func InvalidateStacking(node Node) {
      if let root = node.PortalOverlayRoot {
        Stacking.InvalidateStructure(root)
      }
    }

    internal func Overlay(root Node) Node? -> root.PortalOverlay

    internal func Presented(node Node, requireEnabled bool = false) bool {
      var current = node
      while true {
        if current.Retired || current.PaintInputHidden || requireEnabled && current.Disabled { return false }
        guard let parent = current.Parent else { return true }
        current = parent
      }
    }

    internal func SourceChildCount(node Node) int32 {
      let children = node.Children
      var count int32
      for index in 0 ... children.Count {
        if !children[index].IsPortal { count++ }
      }
      return count
    }

  }
}

internal class PortalState {
  internal var Options FocusScopeOptions?
  internal var Scope FocusScope?
  internal var Dismiss ((PopupDismissReason) -> void)?
  internal var Scrim Node?
}
