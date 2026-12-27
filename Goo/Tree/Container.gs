package Goo

import System
import System.Collections
import System.Collections.Generic
import System.Runtime.CompilerServices

/// Defines an element that contains child blobs.
public class Container : Element, IEnumerable[Blob] {
  internal override func coreBlob() { }

  /// Gets or sets the child list. An assigned list is read once.
  public prop Children IList[Blob] { get -> GetChildren() set -> SetChildren(value) }
  /// Gets or sets the optional retained measure/arrange policy. Nil uses flex layout.
  public prop Layout LayoutAlgorithm? { get -> elLayout set -> elLayout = value }
  internal prop VectorViewport VectorViewport? {
    get -> Rare?.VectorViewport
    set { if let d = mutRare(value != nil) { d.VectorViewport = value } } }
  /// Gets or sets whether dragging this container moves a frameless desktop window.
  public prop DragsWindow bool { get -> elDrags set -> elDrags = value }
  /// Gets or sets optional declarative focus scope options for this container.
  public prop FocusScope FocusScopeOptions? { get -> elFocusScope set -> elFocusScope = value }
  /// Overrides whether this container participates in pointer hit testing.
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

  /// Initializes an empty container.
  public init() : base(BlobKind.Container) { }

  /// Initializes a container with ordered children.
  /// @param children The ordered child blobs.
  public init(@ParamCollection children ReadOnlySpan[Blob]) : base(BlobKind.Container) {
    SetChildrenSpan(children)
  }

  /// Initializes a container with ordered children.
  /// @param children The ordered child blobs.
  public init(children ...Blob) : base(BlobKind.Container) {
    if !Object.ReferenceEquals(children, nil) { SetChildrenSpan(children.AsSpan()) }
  }

  /// Adds a child to the end of the ordered child collection.
  public func Add(child Blob) { Children.Add(child) }
  /// Returns a value-type enumerator over the ordered children.
  public func GetEnumerator() ArraySegment[Blob].Enumerator -> GetChildEnumerator()
  func (IEnumerable[Blob]) GetEnumerator() IEnumerator[Blob] -> GetChildEnumerator()
  func (IEnumerable) GetEnumerator() IEnumerator -> GetChildEnumerator()
}

internal sealed class OwnedChildren : IList[Blob] {
  private let owner Blob?
  internal var Items []Blob = Array.Empty[Blob]()
  internal var Size int32

  internal init(owner Blob?) { this.owner = owner }

  internal init(owner Blob, source IList[Blob]) {
    this.owner = owner
    let n = source.Count
    if n > 0 {
      Items = [n]Blob
      source.CopyTo(Items, 0)
      Size = n
      checkItems()
    }
  }

  internal init(owner Blob, source ReadOnlySpan[Blob]) {
    this.owner = owner
    let n = source.Length
    if n > 0 {
      Items = [n]Blob
      source.CopyTo(Items.AsSpan())
      Size = n
      checkItems()
    }
  }

  private func checkItems() { for i in 0 ... Size { if Object.ReferenceEquals(Items[i], nil) { failItem(i) } } }
  private func checkItem(item Blob, index int32) { if Object.ReferenceEquals(item, nil) { failItem(index) } }
  private func failItem(index int32) ->
    throw ArgumentNullException("children", "Child $index is null: leave it out or use an empty Container.")

  internal func GetSegmentEnumerator() ArraySegment[Blob].Enumerator ->
    Size == 0 ? ArraySegment[Blob].Empty.GetEnumerator() : ArraySegment[Blob](Items, 0, Size).GetEnumerator()

  private func checkMutable() {
    if let cur = owner {
      cur.CheckMutable()
      return
    }
    throw InvalidOperationException("Blob modified after it was returned to Goo")
  }

  private func checkBounds(index int32, allowEnd bool = false) {
    if allowEnd ? uint32(index) > uint32(Size) : uint32(index) >= uint32(Size) {
      throw ArgumentOutOfRangeException("index")
    }
  }

  private func ensureCapacity(min int32) {
    if Items.Length >= min { return }
    let next = [Items.Length == 0 ? 4 : Math.Max(Items.Length * 2, min)]Blob
    if Size > 0 { Array.Copy(Items, 0, next, 0, Size) }
    Items = next
  }

  public prop Count int32 { get -> Size }
  public prop IsReadOnly bool { get -> owner == nil || owner.IsFrozen }
  public prop this[index int32] Blob {
    get { checkBounds(index)
      return Items[index] }
    set { checkMutable()
      checkBounds(index)
      checkItem(value, index)
      Items[index] = value } }

  public func Add(item Blob) {
    checkMutable()
    checkItem(item, Size)
    ensureCapacity(Size + 1)
    Items[Size] = item
    Size++
  }

  public func Clear() {
    checkMutable()
    if Size > 0 {
      Array.Clear(Items, 0, Size)
      Size = 0
    }
  }

  public func Insert(index int32, item Blob) {
    checkMutable()
    checkBounds(index, true)
    checkItem(item, index)
    ensureCapacity(Size + 1)
    if index < Size { Array.Copy(Items, index, Items, index + 1, Size - index) }
    Items[index] = item
    Size++
  }

  public func Remove(item Blob) bool {
    checkMutable()
    let idx = IndexOf(item)
    if idx < 0 { return false }
    RemoveAt(idx)
    return true
  }

  public func RemoveAt(index int32) {
    checkMutable()
    checkBounds(index)
    Size--
    if index < Size { Array.Copy(Items, index + 1, Items, index, Size - index) }
    Array.Clear(Items, Size, 1)
  }

  public func Contains(item Blob) bool -> IndexOf(item) >= 0
  public func IndexOf(item Blob) int32 -> Size == 0 ? -1 : Array.IndexOf(Items, item, 0, Size)
  public func CopyTo(array []Blob, index int32) {
    if Size > 0 { Array.Copy(Items, 0, array, index, Size) }
  }
  public func GetEnumerator() IEnumerator[Blob] -> GetSegmentEnumerator()
  func (IEnumerable) GetEnumerator() IEnumerator -> GetSegmentEnumerator()
}
