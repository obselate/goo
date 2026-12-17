package Goo

import System
import System.Collections.Generic
import System.Threading.Tasks

internal enum BlobKind {
  Other;
  Container;
  Button;
  Portal;
  Text;
  TextEntry;
  TextEditor;
  Shape;
  Image;
  Virtual;
  VirtualRetained;
  Cell;
  GpuSurface;
  Svg;
}

internal data struct TextLinkSpan(Range TextRange, OnClick Action?, OnClickAsync Func[Task]?) { }

internal sealed class BlobRareData {
  internal var Handle ElementHandle?
  internal var LayoutTraits object?
  internal var CustomLayout LayoutAlgorithm?
  internal var VectorViewport VectorViewport?
  internal var Ime TextIme?
  internal var DragDrop DragDropBinding?
  internal var Gestures GestureBinding?
  internal var PassiveTextRanges PassiveTextRangeBlob?
  internal var TextLinks []?TextLinkSpan
  internal var Class string?
  internal var DefaultStyle Style?
  internal var ContainerDragsWindow bool
  internal var ContainerFocusScope FocusScopeOptions?
}

internal sealed class BlobInteractionData {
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
  internal var InputCallbacks InputCallbackSet?
  internal var AccessibilityDeclaration Accessibility?

  internal prop HasPointerCallbacks bool {
    get -> OnClick != nil || OnClickAsync != nil || OnPointerDown != nil || OnPointerMove != nil || OnPointerUp != nil
      || OnPointerCancel != nil || OnPointerDrag != nil || OnWheel != nil
  }
}

/// Base type for all declarative UI tree nodes, including Elements and Cell/Context scopes.
public abstract class Blob {
  private var authoredKey string?
  internal var blobState int32
  internal let CallbackOwner Cell?
  internal var Rare BlobRareData?

  internal init(kind BlobKind = BlobKind.Other) {
    CallbackOwner = ContextEnvironment.CallbackOwner
    blobState = int32(kind) << 24
  }

  internal init(kind BlobKind, callbackOwner Cell?) {
    CallbackOwner = callbackOwner
    blobState = int32(kind) << 24
  }

  internal open func coreBlob();

  internal open prop DeclaredCellType Type { get -> GetType() }

  internal open func CreateCell() Cell ->
    throw InvalidOperationException("${GetType().Name} is not a Cell declaration.")

  internal open func ApplyCellInput(cell Cell) { }

  internal open func MatchesCell(old Cell) bool -> false

  internal prop Kind BlobKind { get -> BlobKind((blobState >> 24) & 255) }
  internal prop IsFrozen bool { get -> (blobState & int32(4096)) != 0 }

  internal prop HasLayoutTraits bool {
    get -> (blobState & int32(8192)) != 0
    set -> blobState = value ? blobState | int32(8192) : blobState & ~int32(8192)
  }

  internal func CheckMutable() {
    if IsFrozen {
      throw InvalidOperationException(GetType().Name + " modified after it was returned to Goo")
    }
  }

  internal func EnsureRare() BlobRareData {
    if let existing = Rare { return existing }
    let created = BlobRareData()
    Rare = created
    return created
  }

  internal open func Freeze(descendants bool = false, depth int32 = 0) {
    if IsFrozen { return }
    if descendants { Reconciler.CheckTreeDepth(depth) }
    blobState = blobState | int32(4096)
  }

  /// Gets or sets the stable key within the sibling list.
  public prop Key string? {
    get -> authoredKey
    set {
      CheckMutable()
      authoredKey = value
    }
  }

  shared {
    internal let emptyChildren IList[Blob] = OwnedChildren(nil, typeof(Blob), Array.Empty[Blob](), 0)
  }
}
