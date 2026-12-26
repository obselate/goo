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

  private func nextTok(v uint64) uint64 -> v == uint64.MaxValue ? 1uL : v + 1uL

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
      if id >= tokens.Length { Array.Resize(&tokens, Math.Max(id + 1, tokens.Length * 2)) }
      tokens[id] = 1uL
      token = 1uL
    }
  }

  internal func Bump(id int32) uint64 {
    if id <= 0 { return 0uL }
    lock gate {
      let next = nextTok(tokens[id])
      tokens[id] = next
      return next
    }
  }

  internal func Release(id int32) {
    if id <= 0 { return }
    lock gate {
      tokens[id] = nextTok(tokens[id])
      if freeCount >= freeIds.Length { Array.Resize(&freeIds, Math.Max(freeCount + 1, freeIds.Length * 2)) }
      freeIds[freeCount] = id
      freeCount++
    }
  }

  internal func IsCurrent(id int32, token uint64) bool {
    let s = tokens
    return id > 0 && token != 0uL && id < s.Length && s[id] == token
  }
}

internal class NodeTextState {
  internal var Layout TextLayout?
  internal var Prior TextLayout?
  internal var Cache List[TextLayout]?
  internal var Analysis TextAnalysis?
  internal var Passive PassiveTextPresentation?
  internal var Selectable bool
  internal var Links []?TextLinkSpan
  internal var FocusLink int32 = -1
}

internal class NodeScrollState {
  internal var X float32
  internal var Y float32
  internal var PX float32
  internal var PY float32
  internal var TX float32
  internal var TY float32
  internal var W float32
  internal var H float32
}

internal class NodeEntryState {
  internal var Shape EntryShapeState?
  internal var History EntryUndoHistory?
  internal var InputOpts TextInputOptions?
  internal var CaretColor Color?
  internal var Buffer string = ""
  internal var Caret int32
  internal var Anchor int32
  internal var ScrollX float32
  internal var BlinkT float64
  internal var PreFocus string = ""
  internal var Placeholder string = ""
  internal var PhColor Color?
  internal var SelColor Color = defaultSelectionColor()
  internal var OnChange Action[string]?
  internal var OnSubmit Action[string]?
}

internal class NodeEditorState {
  internal var Binding TextEditorBinding?
  internal var ReadOnly bool
  internal var AcceptsTab bool = true
  internal var InputOpts TextInputOptions?
  internal var CaretColor Color?
  internal var CurrLine Color
  internal var LineNums bool
  internal var LineNumColor Color = Color(uint8(128), uint8(128), uint8(128))
  internal var Overscan int32
  internal var OnChange Action[TextDocumentChange]?
  internal var OnSubmit Action?
  internal var OnCommand Func[TextCommand, bool]?
  internal var SlotRange TextRange
  internal var SlotKey string = ""
  internal var SlotBlock bool
  internal var BlinkT float64
  internal var SelColor Color = defaultSelectionColor()
}

internal class NodeShapeState {
  internal var Path VectorPath
  internal var Fit ContentFit = ContentFit.Contain
  internal var FillRule FillRule
  internal var FillCurr bool
  internal var FillAlpha float32 = 1.0F
  internal var FillColor Color
  internal var FillGrad Gradient?
  internal var StrokeW Length
  internal var StrokeCurr bool
  internal var StrokeAlpha float32 = 1.0F
  internal var StrokeColor Color
  internal var Cap StrokeCap
  internal var Join StrokeJoin
  internal var VecEff VectorEffect
  internal var Miter float64 = 4.0
  internal var Start float64
  internal var End float64 = 1.0
  internal var Radius float64
  internal var Dashes DashPattern?
  internal var Inset bool = true
  internal var Draw Action[Painter, LayoutSize]?
  internal var Painter Painter?
  internal var LastShapeBlob Shape?
}

internal class NodeContainerFocusScopeState {
  internal var Options FocusScopeOptions
  internal var Scope FocusScope?
  internal var OwnerSet HashSet[Node]?
}

internal class NodePortalState {
  internal var Anchor ElementHandle?
  internal var Placement PortalPlacement
  internal var Bounds PortalPlacementBounds?
  internal var AnchorBounds Rect
  internal var Resolved bool
  internal var State PortalState?
  internal var OverlayRoot Node?
  internal var Overlay Node?
  internal var SourceRoot Node?
}
