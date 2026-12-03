package Goo

import System.Collections.Generic

/// Defines a vertical flex container. Setting FlexDirection throws when mounted.
public class Column : Blob {
  internal override func coreBlob() { }

  /// Gets the ordered child collection. Read-only lists are copied.
  public prop Children IList[Blob] {
    get -> GetChildren()
    set -> SetChildren(value)
  }

  /// Overrides whether this container participates in pointer hit testing.
  /// When omitted, Goo derives the value from authored interaction behavior.
  public prop HitTestSelf bool {
    get -> AuthoredHitTestSelf
    set -> AuthoredHitTestSelf = value
  }

  shared {
    private let defaultEntries StyleEntries = StyleEntries.Single(StyleField.FlexDirection, float32(int32(FlexDirection.Column)))
  }

  /// Initializes an empty vertical flex container.
  public init() : base(BlobKind.Column) {
    initSharedEntries(Column.defaultEntries)
  }

  /// Adds a child to the ordered child collection.
  /// @param child The child to add.
  public func Add(child Blob) -> Children.Add(child)
}
