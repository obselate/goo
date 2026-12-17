package Goo

import System
import System.Collections
import System.Collections.Generic
import System.Runtime.CompilerServices

/// Defines a vertical flex container.
public class Column : Element, IEnumerable[Blob] {
  shared {
    private let defaultEntries StyleEntries = StyleEntries.Single(StyleField.FlexDirection, float32(int32(FlexDirection.Column)))
  }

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

  /// Initializes an empty vertical flex container.
  public init() : base(BlobKind.Container) {
    initSharedEntries(Column.defaultEntries)
  }

  /// Initializes a vertical flex container with ordered children.
  /// @param children The ordered child blobs.
  public init(@ParamCollection children ReadOnlySpan[Blob]) : base(BlobKind.Container) {
    initSharedEntries(Column.defaultEntries)
    SetChildrenSpan(children)
  }

  /// Initializes a vertical flex container with ordered children.
  /// @param children The ordered child blobs.
  public init(children ...Blob) : base(BlobKind.Container) {
    initSharedEntries(Column.defaultEntries)
    if !Object.ReferenceEquals(children, nil) { SetChildrenSpan(children.AsSpan()) }
  }

  /// Adds a child to the end of the ordered child collection.
  public func Add(child Blob) { Children.Add(child) }

  /// Returns a value-type enumerator over the ordered children.
  public func GetEnumerator() ArraySegment[Blob].Enumerator -> GetChildEnumerator()

  func (IEnumerable[Blob]) GetEnumerator() IEnumerator[Blob] -> GetChildEnumerator()
  func (IEnumerable) GetEnumerator() IEnumerator -> GetChildEnumerator()
}
