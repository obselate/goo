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
  public prop MaximizesWindow bool { get -> maximizesWindow set -> setMut(&maximizesWindow, value) }
  /// Gets or sets the optional retained measure/arrange policy. Nil uses flex layout.
  public prop Layout LayoutAlgorithm? { get -> elLayout set -> elLayout = value }
  /// Gets or sets the mutable child list. Read-only lists supplied during initialization are copied.
  public prop Children IList[Blob] { get -> GetChildren() set -> SetChildren(value) }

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

  /// Initializes an empty focusable button.
  public init() : base(BlobKind.Button) { Focusable = true }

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
