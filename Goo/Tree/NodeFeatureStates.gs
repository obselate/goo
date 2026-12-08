package Goo

import System

internal class NodeEditingState {
    internal var EntryShape EntryShapeState?
    internal var EntryHistory EntryUndoHistory?
    internal var EditorBinding TextEditorBinding?
    internal var EditorReadOnly bool
    internal var EditorAcceptsTab bool = true
    internal var InputOptions TextInputOptions?
    internal var EditorCaretColor Color = Color.White
    internal var EditorCurrentLineColor Color
    internal var EditorShowLineNumbers bool
    internal var EditorLineNumberColor Color = Color(uint8(128), uint8(128), uint8(128))
    internal var EditorOverscanLines int32
    internal var EditorOnChange Callback[TextDocumentChange]
    internal var EditorOnSubmit Callback
    internal var EditorSlotRange TextRange
    internal var EditorSlotKey string = ""
    internal var EditorSlotBlock bool
    internal var Buffer string = ""
    internal var Caret int32
    internal var Anchor int32
    internal var EditScrollX float32
    internal var BlinkT float64
    internal var PreFocus string = ""
    internal var Placeholder string = ""
    internal var PlaceholderColor Color?
    internal var SelectionColor Color = defaultSelectionColor()
    internal var OnChange Callback[string]
    internal var OnSubmit Callback[string]
}

internal class NodeShapeState {
    internal var ShapePath VectorPath
    internal var ShapeFit ContentFit = ContentFit.Contain
    internal var ShapeFillRule FillRule
    internal var ShapeFillIsCurrentColor bool
    internal var ShapeFillCurrentColorAlpha float32 = 1.0F
    internal var ShapeFillColor Color
    internal var ShapeFillGradient Gradient?
    internal var ShapeStrokeWidth Length
    internal var ShapeStrokeUseCurrentColor bool
    internal var ShapeStrokeCurrentColorAlpha float32 = 1.0F
    internal var ShapeStrokeColor Color
    internal var ShapeStrokeCap StrokeCap
    internal var ShapeStrokeJoin StrokeJoin
    internal var ShapeVectorEffect VectorEffect
    internal var MiterLimit float64 = 4.0
    internal var StrokeStart float64
    internal var StrokeEnd float64 = 1.0
    internal var ShapeCornerRadius float64
    internal var Dashes DashPattern?
    internal var ShapeStrokeInset bool = true
    internal var PainterDraw Action[Painter, LayoutSize]?
    internal var RetainedPainter Painter?
}

internal class NodePointerState {
    internal var OnClick Callback
    internal var OnPointerDown Callback[PointerEvent]
    internal var OnPointerMove((PointerEvent) -> void)?
    internal var OnPointerUp Callback[PointerEvent]
    internal var OnPointerCancel Callback[PointerEvent]
    internal var OnPointerDrag((PointerDragEvent) -> void)?
    internal var PointerDragThreshold float64
    internal var PointerDragAxis LayoutAxis?
    internal var OnWheel((WheelEvent) -> void)?
}

internal class NodeContainerFocusScopeState {
    internal var Options FocusScopeOptions
    internal var Scope FocusScope?
}

internal class NodePortalState {
    internal var PortalAnchor ElementHandle?
    internal var PortalPlacement PortalPlacement
    internal var PortalBounds PortalPlacementBounds?
    internal var PortalAnchorBounds Rect
    internal var PortalAnchorResolved bool
    internal var RuntimeState PortalState?
    internal var OverlayRoot Node?
    internal var Overlay Node?
    internal var SourceRoot Node?
}
