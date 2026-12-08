package Goo

import System
import System.Collections
import System.Collections.Generic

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

  /// Initializes an empty vertical flex container.
  public init() : base(BlobKind.Container) {
    initSharedEntries(Column.defaultEntries)
  }

  /// Adds a child to the end of the ordered child collection.
  public func Add(child Blob) { Children.Add(child) }

  /// Returns a value-type enumerator over the ordered children.
  public func GetEnumerator() ArraySegment[Blob].Enumerator -> GetChildEnumerator()

  func (IEnumerable[Blob]) GetEnumerator() IEnumerator[Blob] -> GetChildEnumerator()
  func (IEnumerable) GetEnumerator() IEnumerator -> GetChildEnumerator()
}
