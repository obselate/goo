package Goo

import System
import System.Collections
import System.Collections.Generic
import System.Runtime.CompilerServices

/// Defines a vertical flex container.
public class Column : Element, IEnumerable[Blob] {
  shared {
    private let defaultEntries StyleEntries =
      StyleEntries.Single(StyleField.FlexDirection, float32(int32(FlexDirection.Column)))
  }

  internal override func coreBlob() { }

  /// Gets or sets the mutable child list. Read-only lists supplied during initialization are copied.
  public prop Children IList[Blob] { get -> GetChildren() set -> SetChildren(value) }
  /// Gets or sets the optional retained measure/arrange policy. Nil uses flex layout.
  public prop Layout LayoutAlgorithm? { get -> elLayout set -> elLayout = value }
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

  /// Initializes an empty vertical flex container.
  public init() : base(BlobKind.Container) { initSharedEntries(Column.defaultEntries) }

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
