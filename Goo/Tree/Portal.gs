package Goo

import System
import System.Collections
import System.Collections.Generic
import System.Runtime.CompilerServices

/// Specifies the preferred side and alignment of an anchored Portal before
/// automatic edge flipping and viewport containment.
public enum PortalPlacement {
  BottomStart; Bottom; BottomEnd;
  TopStart; Top; TopEnd;
  RightStart; Right; RightEnd;
  LeftStart; Left; LeftEnd;
}

internal func validPortalPlacement(value PortalPlacement) bool {
  let ordinal = int32(value)
  return ordinal >= 0 && ordinal <= int32(PortalPlacement.LeftEnd)
}

/// Presents a logical child subtree in the window overlay while retaining declaration-site ownership.
public class Portal : Element, IEnumerable[Blob] {
  private var declarationAnchor ElementHandle?
  private var declarationPlacement PortalPlacement
  private var declarationAnchorRect ElementRect?
  private var declarationCollisionBounds ElementRect?
  private var declarationHideWhenAnchorClipped bool
  private var declarationFocusScope FocusScopeOptions?
  private var declarationOnDismiss Action[PopupDismissReason]?

  internal override func coreBlob() { }

  /// Gets or sets the mutable child list. Read-only lists supplied during initialization are copied.
  public prop Children IList[Blob] {
    get -> GetChildren()
    set -> SetChildren(value)
  }

  /// Gets or sets the optional retained measure/arrange policy. Nil uses flex layout.
  public prop Layout LayoutAlgorithm? {
    get -> CustomLayouts.BlobValue(this)
    set {
      CheckMutable()
      CustomLayouts.SetBlobValue(this, value)
    }
  }

  /// Overrides whether this portal participates in pointer hit testing.
  public prop HitTestSelf bool {
    get -> AuthoredHitTestSelf
    set -> AuthoredHitTestSelf = value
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
  /// Gets or sets main-axis item distribution.
  public prop JustifyContent JustifyContent? {
    get -> if let o = styleStorage.GetEnumOrdinal(StyleField.JustifyContent) { JustifyContent(o) } else { nil }
    set {
      styleStorage.SetEnum(StyleField.JustifyContent, if let v = value { int32(v) } else { nil }, int32(JustifyContent.SpaceEvenly), "JustifyContent")
      onEntriesMutated()
    }
  }
  /// Gets or sets cross-axis alignment for child items.
  public prop AlignItems AlignItems? {
    get -> if let o = styleStorage.GetEnumOrdinal(StyleField.AlignItems) { AlignItems(o) } else { nil }
    set {
      styleStorage.SetEnum(StyleField.AlignItems, if let v = value { int32(v) } else { nil }, int32(AlignItems.Baseline), "AlignItems")
      onEntriesMutated()
    }
  }
  /// Gets or sets cross-axis line distribution.
  public prop AlignContent AlignContent? {
    get -> if let o = styleStorage.GetEnumOrdinal(StyleField.AlignContent) { AlignContent(o) } else { nil }
    set {
      styleStorage.SetEnum(StyleField.AlignContent, if let v = value { int32(v) } else { nil }, int32(AlignContent.SpaceAround), "AlignContent")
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
  /// Gets or sets the full-window scrim color for Portal.
  public prop Scrim Color? { get -> styleStorage.GetColor(StyleField.Scrim); set {
    styleStorage.SetColor(StyleField.Scrim, value)
    onEntriesMutated()
  } }

  /// Gets or sets the mounted anchor handle.
  public prop Anchor ElementHandle? {
    get -> declarationAnchor
    set {
      CheckMutable()
      declarationAnchor = value
    }
  }

  /// Gets or sets the preferred side and alignment. Defaults to BottomStart.
  public prop Placement PortalPlacement {
    get -> declarationPlacement
    set {
      CheckMutable()
      declarationPlacement = value
    }
  }

  /// Gets or sets a rectangle within Anchor's local border-box coordinates.
  public prop AnchorRect ElementRect? {
    get -> declarationAnchorRect
    set {
      CheckMutable()
      declarationAnchorRect = value
    }
  }

  /// Gets or sets collision bounds in window logical coordinates.
  public prop CollisionBounds ElementRect? {
    get -> declarationCollisionBounds
    set {
      CheckMutable()
      declarationCollisionBounds = value
    }
  }

  /// Gets or sets whether presentation hides when AnchorRect is fully clipped by the anchor's ancestors.
  public prop HideWhenAnchorClipped bool {
    get -> declarationHideWhenAnchorClipped
    set {
      CheckMutable()
      declarationHideWhenAnchorClipped = value
    }
  }

  /// Gets or sets the focus scope options.
  public prop FocusScope FocusScopeOptions? {
    get -> declarationFocusScope
    set {
      CheckMutable()
      declarationFocusScope = value
    }
  }

  /// Gets or sets the dismiss callback for Escape or outside presses.
  public prop OnDismiss Action[PopupDismissReason]? {
    get -> declarationOnDismiss
    set {
      CheckMutable()
      declarationOnDismiss = value
    }
  }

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

    internal func State(n Node) PortalState? -> n.PortalRuntimeState

    internal func Configure(n Node, options FocusScopeOptions?, dismiss Action[PopupDismissReason]?,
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
  internal var Dismiss Action[PopupDismissReason]?
  internal var Scrim Node?
}
