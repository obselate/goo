package Goo

import System.Collections.Generic

/// Defines a semantic button container with pointer and keyboard activation.
public class Button : Blob {
  internal prop MaximizesWindow bool{ get; set }
  internal override func coreBlob() {
  }

  /// Gets the mutable child list. Read-only lists supplied during initialization are copied.
  /// Siblings can mix keyed and unkeyed entries. Keyed children match by key; unkeyed children match only at the same absolute sibling index.
  public prop Children IList[Blob]{
    get -> GetChildren()
    set -> SetChildren(value)
  }

  /// Initializes an empty button.
  public init() : base(BlobKind.Button) {
    Focusable = true
    JustifyContent = JustifyContent.Center
    AlignItems = AlignItems.Center
  }

  /// Adds a child to the end of the ordered child collection.
  /// @param child The child to add.
  public func Add(child Blob) {
    Children.Add(child)
  }
}
