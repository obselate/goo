package Goo

import System
import System.Collections
import System.Collections.Generic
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

  /// Initializes an empty focusable button.
  public init() : base(BlobKind.Button) {
    Focusable = true
  }

  /// Initializes a focusable button with a click callback.
  public init(onClick Callback) : base(BlobKind.Button) {
    Focusable = true
    OnClick = onClick
  }

  /// Initializes a focusable button with a synchronous click handler.
  public init(onClick Action?) : base(BlobKind.Button) {
    Focusable = true
    OnClick = Callback(onClick)
  }

  /// Initializes a focusable button with an asynchronous click handler.
  public init(onClick Func[Task]?) : base(BlobKind.Button) {
    Focusable = true
    OnClick = Callback(onClick)
  }

  /// Adds a child to the end of the ordered child collection.
  public func Add(child Blob) { Children.Add(child) }

  /// Returns a value-type enumerator over the ordered children.
  public func GetEnumerator() ArraySegment[Blob].Enumerator -> GetChildEnumerator()

  func (IEnumerable[Blob]) GetEnumerator() IEnumerator[Blob] -> GetChildEnumerator()
  func (IEnumerable) GetEnumerator() IEnumerator -> GetChildEnumerator()
}
