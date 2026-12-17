package Goo

import System
import System.Collections
import System.Collections.Generic
import System.Runtime.CompilerServices

/// Defines an element that contains child blobs.
public class Container : Element, IEnumerable[Blob] {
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

  internal prop VectorViewport VectorViewport? {
    get -> Rare?.VectorViewport
    set {
      CheckMutable()
      if let next = value { EnsureRare().VectorViewport = next }
      else if let rare = Rare { rare.VectorViewport = nil }
    }
  }

  /// Gets or sets whether dragging this container moves a frameless desktop window.
  public prop DragsWindow bool {
    get -> Rare?.ContainerDragsWindow ?? false
    set {
      CheckMutable()
      if value { EnsureRare().ContainerDragsWindow = true }
      else if let rare = Rare { rare.ContainerDragsWindow = false }
    }
  }

  /// Gets or sets optional declarative focus scope options for this container.
  public prop FocusScope FocusScopeOptions? {
    get -> Rare?.ContainerFocusScope
    set {
      CheckMutable()
      if let next = value { EnsureRare().ContainerFocusScope = next }
      else if let rare = Rare { rare.ContainerFocusScope = nil }
    }
  }

  /// Overrides whether this container participates in pointer hit testing.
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
  private let ownerType Type
  internal var Items []Blob
  internal var Size int32
  internal prop Owner Blob? { get -> owner }

  internal init(owner Blob) {
    this.owner = owner
    ownerType = owner.GetType()
    Items = Array.Empty[Blob]()
    Size = 0
  }

  internal init(owner Blob?, ownerType Type, source IList[Blob]) {
    this.owner = owner
    this.ownerType = ownerType
    let n = source.Count
    if n == 0 {
      Items = Array.Empty[Blob]()
      Size = 0
    } else {
      let copy = [n]Blob
      source.CopyTo(copy, 0)
      Items = copy
      Size = n
    }
  }

  internal init(owner Blob?, ownerType Type, source ReadOnlySpan[Blob]) {
    this.owner = owner
    this.ownerType = ownerType
    let n = source.Length
    if n == 0 {
      Items = Array.Empty[Blob]()
      Size = 0
    } else {
      let copy = [n]Blob
      source.CopyTo(copy.AsSpan())
      Items = copy
      Size = n
    }
  }

  internal init(owner Blob?, ownerType Type, items []Blob, size int32) {
    this.owner = owner
    this.ownerType = ownerType
    Items = items
    Size = size
  }

  internal func GetSegmentEnumerator() ArraySegment[Blob].Enumerator ->
    Size == 0 ? ArraySegment[Blob].Empty.GetEnumerator() : ArraySegment[Blob](Items, 0, Size).GetEnumerator()

  private func checkMutable() {
    if let current = owner {
      current.CheckMutable()
      return
    }
    throw InvalidOperationException(ownerType.Name + " modified after it was returned to Goo")
  }

  private func ensureCapacity(min int32) {
    if Items.Length >= min { return }
    let nextCap = Items.Length == 0 ? 4 : Math.Max(Items.Length * 2, min)
    let next = [nextCap]Blob
    if Size > 0 { Array.Copy(Items, 0, next, 0, Size) }
    Items = next
  }

  public prop Count int32 { get -> Size }
  public prop IsReadOnly bool { get -> owner == nil || owner.IsFrozen }
  public prop this[index int32] Blob {
    get {
      if uint32(index) >= uint32(Size) { throw ArgumentOutOfRangeException("index") }
      return Items[index]
    }
    set {
      checkMutable()
      if uint32(index) >= uint32(Size) { throw ArgumentOutOfRangeException("index") }
      Items[index] = value
    }
  }

  public func Add(item Blob) {
    checkMutable()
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
    if uint32(index) > uint32(Size) { throw ArgumentOutOfRangeException("index") }
    ensureCapacity(Size + 1)
    if index < Size { Array.Copy(Items, index, Items, index + 1, Size - index) }
    Items[index] = item
    Size++
  }

  public func Remove(item Blob) bool {
    checkMutable()
    let index = IndexOf(item)
    if index < 0 { return false }
    RemoveAt(index)
    return true
  }

  public func RemoveAt(index int32) {
    checkMutable()
    if uint32(index) >= uint32(Size) { throw ArgumentOutOfRangeException("index") }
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
