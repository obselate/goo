package Goo

import System
import System.Collections
import System.Collections.Generic
import System.Runtime.CompilerServices
import System.Threading.Tasks

/// Defines a semantic button container with native pointer and keyboard (Enter and Space) activation.
public class Button : Element, IEnumerable[Blob] {
  private var maximizesWindow bool

  internal override func coreBlob() { }

  /// Gets or sets whether this button reports as the native window maximize/restore button for frameless titlebars.
  public prop MaximizesWindow bool {
    get -> maximizesWindow
    set {
      CheckMutable()
      maximizesWindow = value
    }
  }

  /// Gets or sets the optional retained measure/arrange policy. Nil uses flex layout.
  public prop Layout LayoutAlgorithm? {
    get -> CustomLayouts.BlobValue(this)
    set {
      CheckMutable()
      CustomLayouts.SetBlobValue(this, value)
    }
  }

  /// Gets or sets the mutable child list. Read-only lists supplied during initialization are copied.
  public prop Children IList[Blob] {
    get -> GetChildren()
    set -> SetChildren(value)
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

  /// Initializes an empty focusable button.
  public init() : base(BlobKind.Button) {
    Focusable = true
  }

  /// Initializes a focusable button with ordered children.
  /// @param children The ordered child blobs.
  public init(@ParamCollection children ReadOnlySpan[Blob]) : base(BlobKind.Button) {
    Focusable = true
    SetChildrenSpan(children)
  }

  /// Initializes a focusable button with ordered children.
  /// @param children The ordered child blobs.
  public init(children ...Blob) : base(BlobKind.Button) {
    Focusable = true
    if !Object.ReferenceEquals(children, nil) { SetChildrenSpan(children.AsSpan()) }
  }

  /// Initializes a focusable button with a click handler.
  public init(onClick Action?) : base(BlobKind.Button) {
    Focusable = true
    OnClick = onClick
  }

  /// Initializes a focusable button with a tracked asynchronous click handler.
  public init(onClickAsync Func[Task]?) : base(BlobKind.Button) {
    Focusable = true
    OnClickAsync = onClickAsync
  }

  /// Initializes a focusable button with a click handler and ordered children.
  /// @param onClick The click handler.
  /// @param children The ordered child blobs.
  public init(onClick Action?, @ParamCollection children ReadOnlySpan[Blob]) : base(BlobKind.Button) {
    Focusable = true
    OnClick = onClick
    SetChildrenSpan(children)
  }

  /// Initializes a focusable button with a click handler and ordered children.
  /// @param onClick The click handler.
  /// @param children The ordered child blobs.
  public init(onClick Action?, children ...Blob) : base(BlobKind.Button) {
    Focusable = true
    OnClick = onClick
    if !Object.ReferenceEquals(children, nil) { SetChildrenSpan(children.AsSpan()) }
  }

  /// Initializes a focusable button with a tracked asynchronous click handler and ordered children.
  /// @param onClickAsync The asynchronous click handler.
  /// @param children The ordered child blobs.
  public init(onClickAsync Func[Task]?, @ParamCollection children ReadOnlySpan[Blob]) : base(BlobKind.Button) {
    Focusable = true
    OnClickAsync = onClickAsync
    SetChildrenSpan(children)
  }

  /// Initializes a focusable button with a tracked asynchronous click handler and ordered children.
  /// @param onClickAsync The asynchronous click handler.
  /// @param children The ordered child blobs.
  public init(onClickAsync Func[Task]?, children ...Blob) : base(BlobKind.Button) {
    Focusable = true
    OnClickAsync = onClickAsync
    if !Object.ReferenceEquals(children, nil) { SetChildrenSpan(children.AsSpan()) }
  }

  /// Adds a child to the end of the ordered child collection.
  public func Add(child Blob) { Children.Add(child) }

  /// Returns a value-type enumerator over the ordered children.
  public func GetEnumerator() ArraySegment[Blob].Enumerator -> GetChildEnumerator()

  func (IEnumerable[Blob]) GetEnumerator() IEnumerator[Blob] -> GetChildEnumerator()
  func (IEnumerable) GetEnumerator() IEnumerator -> GetChildEnumerator()
}
