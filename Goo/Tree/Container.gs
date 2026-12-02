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

  internal init(owner Blob?, ownerType Type, items []Blob, size int32) {
    this.owner = owner
    this.ownerType = ownerType
    Items = items
    Size = size
  }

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
  public func GetEnumerator() IEnumerator[Blob] {
    let list = List[Blob](Size)
    for i in 0 ... Size { list.Add(Items[i]) }
    return list.GetEnumerator()
  }
  func (IEnumerable) GetEnumerator() IEnumerator -> GetEnumerator()
}
