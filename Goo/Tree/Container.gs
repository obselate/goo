package Goo

import System
import System.Collections
import System.Collections.Generic
import System.Runtime.CompilerServices

/// Defines an element that contains child blobs.
public class Container : Blob {
  internal override func coreBlob() {
  }

  /// Gets the mutable child list. Read-only lists supplied during initialization are copied.
  /// Siblings can mix keyed and unkeyed entries. Keyed children match by key; unkeyed children match only at the same absolute sibling index.
  public prop Children IList[Blob]{
    get -> GetChildren()
    set -> SetChildren(value)
  }
  /// Gets the optional retained measure/arrange policy. Nil uses the normal flex layout; replace the immutable policy when its configuration changes.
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
  internal prop DragsWindow bool{ get; set }
  /// Overrides whether this container participates in pointer hit testing.
  /// When omitted, Goo derives the value from authored interaction behavior.
  public prop HitTestSelf bool{
    get -> AuthoredHitTestSelf
    set -> AuthoredHitTestSelf = value
  }

  /// Initializes an empty child collection.
  public init() : base(BlobKind.Container) { }

  /// Adds a child to the end of the ordered child collection.
  /// @param child The child to add.
  public func Add(child Blob) {
    Children.Add(child)
  }
}

internal sealed class FrozenChildren : IList[Blob] {
  private let owner Type
  private let values []Blob

  internal init(owner Type, source IList[Blob]?) {
    this.owner = owner
    let copy = (source?.Count ?? 0) == 0 ? Array.Empty[Blob]() : [source!!.Count]Blob
    source?.CopyTo(copy, 0)
    values = copy
  }

  private func modified() Exception ->
    InvalidOperationException(owner.Name + " modified after it was returned to Goo")

  public prop Count int32 { get -> values.Length }
  public prop IsReadOnly bool { get -> true }
  public prop this[index int32] Blob {
    get -> values[index]
    set { throw modified() }
  }
  public func Add(item Blob) { throw modified() }
  public func Clear() { throw modified() }
  public func Insert(index int32, item Blob) { throw modified() }
  public func Remove(item Blob) bool { throw modified() }
  public func RemoveAt(index int32) { throw modified() }
  public func Contains(item Blob) bool -> Array.IndexOf(values, item) >= 0
  public func IndexOf(item Blob) int32 -> Array.IndexOf(values, item)
  public func CopyTo(array []Blob, index int32) { Array.Copy(values, 0, array, index, values.Length) }
  public func GetEnumerator() IEnumerator[Blob] -> (values as IList[Blob])!!.GetEnumerator()
  func (IEnumerable) GetEnumerator() IEnumerator -> values.GetEnumerator()
}

internal sealed class OwnedChildren : IList[Blob] {
  private let owner Blob
  private let values List[Blob]
  internal prop Owner Blob { get -> owner }

  internal init(owner Blob) {
    this.owner = owner
    values = List[Blob]()
  }

  internal init(owner Blob, source IList[Blob]) {
    this.owner = owner
    values = List[Blob](source)
  }

  public prop Count int32 { get -> values.Count }
  public prop IsReadOnly bool { get -> owner.IsFrozen }
  public prop this[index int32] Blob {
    get -> values[index]
    set {
      owner.CheckMutable()
      values[index] = value
    }
  }

  public func Add(item Blob) {
    owner.CheckMutable()
    values.Add(item)
  }

  public func Clear() {
    owner.CheckMutable()
    values.Clear()
  }

  public func Insert(index int32, item Blob) {
    owner.CheckMutable()
    values.Insert(index, item)
  }

  public func Remove(item Blob) bool {
    owner.CheckMutable()
    return values.Remove(item)
  }

  public func RemoveAt(index int32) {
    owner.CheckMutable()
    values.RemoveAt(index)
  }

  public func Contains(item Blob) bool -> values.Contains(item)
  public func IndexOf(item Blob) int32 -> values.IndexOf(item)
  public func CopyTo(array []Blob, index int32) { values.CopyTo(array, index) }
  public func GetEnumerator() IEnumerator[Blob] -> values.GetEnumerator()
  func (IEnumerable) GetEnumerator() IEnumerator -> GetEnumerator()
}
