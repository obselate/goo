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
  Sized;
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
  internal var DefaultStyle Style?
  internal var ContainerDragsWindow bool
  internal var ContainerFocusScope FocusScopeOptions?
}

/// Holds an Accessibility with the AccessibilityName and AccessibilityRole of the same element.
internal sealed class AccessibilityParts {
  internal var Declared Accessibility?
  internal var Name string = ""
  internal var Role AccessibilityRole

  internal prop IsSet bool { get -> Name != "" || Role != AccessibilityRole.Auto }
  internal prop Base Accessibility { get -> Declared ?? AccessibilityMetadata.Empty }
  /// Gets the values of Declared with Name and Role on top.
  internal prop Core CoreSubA11yCore {
    get {
      var core = Base.D
      if Name != "" { core.Name = Name }
      if Role != AccessibilityRole.Auto { core.Role = Role }
      return core
    }
  }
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
  /// An Accessibility, or AccessibilityParts after AccessibilityName or AccessibilityRole was set.
  private var accessibility object?

  internal prop Accessibility Accessibility? {
    get -> accessibility is AccessibilityParts parts ? parts.Declared : accessibility as Accessibility?
    set { if accessibility is AccessibilityParts parts { parts.Declared = value } else { accessibility = value } }
  }
  internal func EnsureAccessibilityParts() AccessibilityParts {
    if accessibility is AccessibilityParts parts { return parts }
    let made = AccessibilityParts{ Declared: accessibility as Accessibility? }
    accessibility = made
    return made
  }

  internal prop HasAccessibility bool {
    get -> accessibility is AccessibilityParts parts
      ? parts.Declared != nil || parts.IsSet : accessibility != nil
  }
  /// Gets the declaration with the name and role shortcuts on top.
  internal func MergedAccessibility() Accessibility? {
    guard let parts = accessibility as AccessibilityParts? && parts.IsSet else { return Accessibility }
    let merged = if let declared = parts.Declared { Goo.Accessibility{...declared} } else { Goo.Accessibility() }
    merged.D = parts.Core
    return merged
  }
  /// Reports whether MergedAccessibility would equal current, without making it.
  internal func MergesTo(current Accessibility?) bool {
    guard let parts = accessibility as AccessibilityParts? && parts.IsSet && current != nil else { return false }
    return current.D.Equals(parts.Core) && sameA11yRest(current, parts.Base)
  }

  internal prop PointerMask int32 {
    get -> (OnClick != nil ? 1 : 0) | (OnClickAsync != nil ? 2 : 0) | (OnPointerDown != nil ? 4 : 0)
      | (OnPointerMove != nil ? 8 : 0) | (OnPointerUp != nil ? 16 : 0)
      | (OnPointerCancel != nil ? 32 : 0) | (OnPointerDrag != nil ? 64 : 0)
      | (OnWheel != nil ? 128 : 0)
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
  internal prop IsFrozen bool { get -> bit(4096) }
  internal prop HasLayoutTraits bool { get -> bit(8192) set -> setBit(8192, value) }

  internal func bit(mask int32) bool -> (blobState & mask) != 0
  internal func setBit(mask int32, v bool) {
    blobState = v ? blobState | mask : blobState & ~mask
  }
  internal func mutBit(mask int32, v bool) {
    CheckMutable()
    setBit(mask, v)
  }
  internal func setMut[T](ref field T, value T) {
    CheckMutable()
    field = value
  }

  internal func CheckMutable() {
    if IsFrozen {
      throw InvalidOperationException(GetType().Name + " modified after it was returned to Goo")
    }
  }

  internal func EnsureRare() BlobRareData -> Rare ??= BlobRareData()

  internal open func Freeze(descendants bool = false, depth int32 = 0) {
    if IsFrozen { return }
    if descendants { Reconciler.CheckTreeDepth(depth) }
    blobState = blobState | 4096
  }

  /// Gets or sets the stable key within the sibling list.
  public prop Key string? { get -> authoredKey set -> setMut(&authoredKey, value) }

  shared {
    internal let emptyChildren IList[Blob] = OwnedChildren(nil, typeof(Blob), Array.Empty[Blob](), 0)
  }
}
