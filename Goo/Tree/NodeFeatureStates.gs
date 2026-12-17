package Goo

import System
import System.Collections.Generic
import System.Threading.Tasks

internal shared class NodeSceneIds {
    private let gate object = Object()
    private var nextId int32 = 1
    private var freeIds []int32 = [64]int32
    private var freeCount int32
    private var tokens []uint64 = [64]uint64

    internal func Acquire(out id int32, out token uint64) {
        lock gate {
            if freeCount > 0 {
                freeCount--
                id = freeIds[freeCount]
                token = tokens[id]
                return
            }
            id = nextId
            nextId++
            if id >= tokens.Length {
                let next = [Math.Max(id + 1, tokens.Length * 2)]uint64
                Array.Copy(tokens, next, tokens.Length)
                tokens = next
            }
            tokens[id] = 1uL
            token = 1uL
        }
    }

    internal func Bump(id int32) uint64 {
        if id <= 0 { return 0uL }
        lock gate {
            let current = tokens[id]
            let next = current == uint64.MaxValue ? 1uL : current + 1uL
            tokens[id] = next
            return next
        }
    }

    internal func Release(id int32) {
        if id <= 0 { return }
        lock gate {
            let current = tokens[id]
            tokens[id] = current == uint64.MaxValue ? 1uL : current + 1uL
            if freeCount >= freeIds.Length {
                let next = [Math.Max(freeCount + 1, freeIds.Length * 2)]int32
                Array.Copy(freeIds, next, freeCount)
                freeIds = next
            }
            freeIds[freeCount] = id
            freeCount++
        }
    }

    internal func IsCurrent(id int32, token uint64) bool {
        if id <= 0 || token == 0uL { return false }
        let snapshot = tokens
        return id < snapshot.Length && snapshot[id] == token
    }
}

internal class NodeTextState {
    internal var TextLayout TextLayout?
    internal var PriorTextLayout TextLayout?
    internal var TextLayoutCache List[TextLayout]?
    internal var TextAnalysis TextAnalysis?
    internal var PassiveTextPresentation PassiveTextPresentation?
    internal var Selectable bool
    internal var TextLinks []?TextLinkSpan
    internal var FocusedTextLink int32 = -1
}

internal class NodeScrollState {
    internal var ScrollX float32
    internal var ScrollY float32
    internal var PlacedScrollX float32
    internal var PlacedScrollY float32
    internal var ScrollTargetX float32
    internal var ScrollTargetY float32
    internal var ContentW float32
    internal var ContentH float32
}

internal class NodeEntryState {
    internal var EntryShape EntryShapeState?
    internal var EntryHistory EntryUndoHistory?
    internal var InputOptions TextInputOptions?
    internal var CaretColor Color?
    internal var Buffer string = ""
    internal var Caret int32
    internal var Anchor int32
    internal var EditScrollX float32
    internal var BlinkT float64
    internal var PreFocus string = ""
    internal var Placeholder string = ""
    internal var PlaceholderColor Color?
    internal var SelectionColor Color = defaultSelectionColor()
    internal var OnChange Action[string]?
    internal var OnSubmit Action[string]?
}

internal class NodeEditorState {
    internal var EditorBinding TextEditorBinding?
    internal var EditorReadOnly bool
    internal var EditorAcceptsTab bool = true
    internal var InputOptions TextInputOptions?
    internal var CaretColor Color?
    internal var EditorCurrentLineColor Color
    internal var EditorShowLineNumbers bool
    internal var EditorLineNumberColor Color = Color(uint8(128), uint8(128), uint8(128))
    internal var EditorOverscanLines int32
    internal var EditorOnChange Action[TextDocumentChange]?
    internal var EditorOnSubmit Action?
    internal var EditorSlotRange TextRange
    internal var EditorSlotKey string = ""
    internal var EditorSlotBlock bool
    internal var BlinkT float64
    internal var SelectionColor Color = defaultSelectionColor()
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
    internal var OnClick Action?
    internal var OnClickAsync Func[Task]?
    internal var OnPointerDown Action[PointerEvent]?
    internal var OnPointerMove Action[PointerEvent]?
    internal var OnPointerUp Action[PointerEvent]?
    internal var OnPointerCancel Action[PointerEvent]?
    internal var OnPointerDrag Action[PointerDragEvent]?
    internal var PointerDragThreshold float64
    internal var PointerDragAxis LayoutAxis?
    internal var OnWheel Action[WheelEvent]?
}

internal class NodeContainerFocusScopeState {
    internal var Options FocusScopeOptions
    internal var Scope FocusScope?
    internal var OwnerSet HashSet[Node]?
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
