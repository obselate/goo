package Goo

import System.Collections.Generic
import System.Threading

internal class AccessibilityMetadata {
  shared {
    private var relationshipCount int32

    internal prop HasRelationships bool { get -> Volatile.Read(&relationshipCount) > 0 }

    private func setDeclaration(n Node, next Accessibility?) {
      let hadRelationships = n.AccessibilityDeclaration?.Relationships != nil
      let hasRelationships = next?.Relationships != nil
      if hadRelationships != hasRelationships {
        if hasRelationships { Interlocked.Increment(&relationshipCount) }
        else { Interlocked.Decrement(&relationshipCount) }
      }
      n.AccessibilityDeclaration = next
      n.HasAccessibilityDeclaration = next != nil
    }

    internal func MoveAttachment(attachment AccessibilityAttachmentCell, next Node?, registry AccessibilityAttachmentRegistry) {
      if let prior = attachment.TargetNode && prior != next {
        if let source = prior.AccessibilityAttachmentSource {
          source.Attachments.Remove(attachment)
          source.Registry.Nodes.Add(prior)
        }
      }
      if let node = next {
        var source = node.AccessibilityAttachmentSource
        if source == nil {
          source = AttachmentSource(Value(node), registry)
          node.AccessibilityAttachmentSource = source
        }
        if attachment.TargetNode != next { source.Attachments.Add(attachment) }
        source.Registry.Nodes.Add(node)
      }
      attachment.TargetNode = next
    }

    internal func RefreshAttachments(n Node) bool {
      guard let source = n.AccessibilityAttachmentSource else { return false }
      if n.Retired {
        n.AccessibilityAttachmentSource = nil
        return false
      }
      var next = source.Value
      source.Attachments.Sort((left, right) -> left.Depth().CompareTo(right.Depth()))
      for attachment in source.Attachments { next = mergeAttachment(next, attachment.Declaration) }
      if source.Attachments.Count == 0 { n.AccessibilityAttachmentSource = nil }
      if sameAccessibility(Value(n), next) { return false }
      setDeclaration(n, next)
      return true
    }

    private func mergeAttachment(prior Accessibility?, attachment AccessibilityAttachment) Accessibility? {
      if attachment.Relationships == nil && attachment.Required == nil && attachment.Invalid == nil { return prior }
      let next = if let prior = prior { Accessibility{...prior} } else { Accessibility{} }
      if let additions = attachment.Relationships {
        let existing = prior?.Relationships ?? AccessibilityRelationships{}
        next.Relationships = AccessibilityRelationships{...existing,
          LabelledBy: appendHandles(existing.RawSlot(0), additions.RawSlot(0)),
          DescribedBy: appendHandles(existing.RawSlot(1), additions.RawSlot(1)),
          ErrorMessage: appendHandles(existing.RawSlot(5), additions.RawSlot(5)),
          Controls: appendHandles(existing.RawSlot(2), additions.RawSlot(2)),
          Owns: appendHandles(existing.RawSlot(3), additions.RawSlot(3)),
          FlowTo: appendHandles(existing.RawSlot(4), additions.RawSlot(4)),
          ActiveDescendant: additions.ActiveDescendant ?? existing.ActiveDescendant}
      }
      if let required = attachment.Required { next.Required = required }
      if let invalid = attachment.Invalid { next.Invalid = invalid }
      next.Freeze(typeof(AccessibilityAttachment))
      return next
    }

    private func appendHandles(existing []ElementHandle, additions []ElementHandle) []ElementHandle {
      if additions.Length == 0 { return existing }
      let result = List[ElementHandle](existing)
      for handle in additions { if !result.Contains(handle) { result.Add(handle) } }
      return result.ToArray()
    }

    internal func BlobValue(b Blob) Accessibility? -> (b as Element?)?.accessibilityDeclaration
    internal func SetBlobValue(b Blob, value Accessibility?) {
      if let el = b as Element? { el.accessibilityDeclaration = value }
    }
    internal func Value(n Node) Accessibility? -> n.AccessibilityDeclaration

    internal func Sync(n Node, b Blob) bool {
      let next = (b as Element?)?.accessibilityDeclaration
      if let source = n.AccessibilityAttachmentSource {
        next?.Validate()
        if !sameAccessibility(source.Value, next) {
          source.Value = next
          source.Registry.Nodes.Add(n)
        }
        return false
      }
      let prior = n.AccessibilityDeclaration
      next?.Validate()
      if sameAccessibility(prior, next) { return false }
      setDeclaration(n, next)
      return true
    }

    internal func Remove(n Node) {
      if let source = n.AccessibilityAttachmentSource {
        source.Registry.Nodes.Remove(n)
        n.AccessibilityAttachmentSource = nil
      }
      setDeclaration(n, nil)
    }
  }
}

internal class AttachmentSource {
  internal var Value Accessibility?
  internal let Registry AccessibilityAttachmentRegistry
  internal let Attachments List[AccessibilityAttachmentCell] = List[AccessibilityAttachmentCell]()

  internal init(value Accessibility?, registry AccessibilityAttachmentRegistry) {
    Value = value
    Registry = registry
  }
}

internal data struct AccessibilityAttachment {
  internal var Content Blob
  internal var Target ElementHandle?
  internal var Relationships AccessibilityRelationships?
  internal var Required bool?
  internal var Invalid bool?
}

internal class AccessibilityAttachmentElement : CellElement {
  private let declaration AccessibilityAttachment

  internal init(value AccessibilityAttachment) {
    declaration = value
    Key = value.Content.Key
    CellType = typeof(AccessibilityAttachmentCell)
  }

  internal override func CreateCell() Cell -> AccessibilityAttachmentCell()

  internal override func ApplyCellInput(cell Cell) {
    let target = (cell as AccessibilityAttachmentCell)!!
    if !target.Declaration.Equals(declaration) {
      target.Declaration = declaration
      target.RequestRebuild()
    }
  }
}

internal sealed class AccessibilityAttachmentCell : Cell, IDisposable {
  internal var Declaration AccessibilityAttachment
  internal var TargetNode Node?
  internal var Queued bool
  private var registry AccessibilityAttachmentRegistry?
  private var handle ElementHandle?

  internal func RenderAttachment() Blob {
    Declaration.Relationships?.Freeze(typeof(AccessibilityAttachment))
    return Declaration.Content
  }

  internal func Register(value AccessibilityAttachmentRegistry) {
    registry = value
    if handle != Declaration.Target {
      handle?.AccessibilityAttachments?.Remove(this)
      handle = Declaration.Target
      if let target = handle {
        target.AccessibilityAttachments ??= List[AccessibilityAttachmentCell]()
        target.AccessibilityAttachments!!.Add(this)
      }
    }
    Invalidate()
  }

  internal func Invalidate() {
    if Queued || registry == nil { return }
    Queued = true
    registry!!.Pending.Add(this)
  }

  internal func Resolve() {
    let root = mountedNode
    let target = if let handle = Declaration.Target { handle.AttachedNode() } else { root }
    var ancestor = target
    while ancestor != nil && ancestor != root { ancestor = ancestor.Parent }
    let next = if root != nil && ancestor != nil && target?.Retired != true { target } else { nil }
    AccessibilityMetadata.MoveAttachment(this, next, registry!!)
  }

  public func Dispose() {
    registry?.Pending.Remove(this)
    Queued = false
    handle?.AccessibilityAttachments?.Remove(this)
    handle = nil
    if let value = registry { AccessibilityMetadata.MoveAttachment(this, nil, value) }
    registry = nil
  }

  internal func Depth() int32 {
    var result int32
    var owner = mountedOwner
    while let parent = owner {
      result++
      owner = parent.mountedOwner
    }
    var node = mountedNode?.Parent
    while let parent = node {
      result++
      node = parent.Parent
    }
    return result
  }
}

internal class AccessibilityAttachmentRegistry {
  internal let Pending List[AccessibilityAttachmentCell] = List[AccessibilityAttachmentCell]()
  internal let Nodes HashSet[Node] = HashSet[Node]()

  internal func Flush() bool {
    for attachment in Pending {
      attachment.Queued = false
      if !attachment.disposed { attachment.Resolve() }
    }
    Pending.Clear()
    var changed = false
    for node in Nodes {
      if AccessibilityMetadata.RefreshAttachments(node) { changed = true }
    }
    Nodes.Clear()
    return changed
  }
}

internal partial class Reconciler {
  private var semanticAttachments AccessibilityAttachmentRegistry?

  private func attachmentRegistry() AccessibilityAttachmentRegistry {
    if let owner = Owner {
      owner.SemanticAttachments ??= AccessibilityAttachmentRegistry()
      return owner.SemanticAttachments!!
    }
    semanticAttachments ??= AccessibilityAttachmentRegistry()
    return semanticAttachments!!
  }

  private func applySemanticAttachments() {
    let registry = if let owner = Owner { owner.SemanticAttachments } else { semanticAttachments }
    if registry?.Flush() == true { MarkEffects(ReconcileEffects.Accessibility) }
  }
}

private func sameAccessibility(left Accessibility?, right Accessibility?) bool {
  if left == nil || right == nil { return left == right }
  let a = left
  let b = right
  return a.Role == b.Role && a.CustomRole == b.CustomRole && a.Name == b.Name
    && a.Description == b.Description && a.Value == b.Value && sameValue(a.Range, b.Range)
    && a.Checked == b.Checked && a.Selected == b.Selected && a.Expanded == b.Expanded
    && a.ReadOnly == b.ReadOnly && a.Required == b.Required && a.Invalid == b.Invalid
    && a.PositionInSet == b.PositionInSet && a.SizeOfSet == b.SizeOfSet
    && a.RowIndex == b.RowIndex && a.ColumnIndex == b.ColumnIndex
    && a.RowCount == b.RowCount && a.ColumnCount == b.ColumnCount
    && a.Busy == b.Busy && a.Level == b.Level && a.Orientation == b.Orientation
    && a.Modal == b.Modal && a.Multiline == b.Multiline && a.MultiSelectable == b.MultiSelectable
    && a.HasPopup == b.HasPopup && a.Live == b.Live && a.Atomic == b.Atomic && a.Hidden == b.Hidden
    && sameArray(a.RawActions, b.RawActions) && a.OnAction == b.OnAction
    && sameRelationships(a.Relationships, b.Relationships)
}

private func sameValue(left AccessibilityValue?, right AccessibilityValue?) bool ->
  if let a = left, let b = right {
    a.Now == b.Now && a.Minimum == b.Minimum && a.Maximum == b.Maximum && a.Text == b.Text
  } else { left == right }

private func sameRelationships(left AccessibilityRelationships?, right AccessibilityRelationships?) bool {
  if left == nil || right == nil { return left == right }
  let a = left
  let b = right
  if a.ActiveDescendant != b.ActiveDescendant { return false }
  for i in 0 ... AccessibilityRelationships.SlotCount {
    if !sameArray(a.RawSlot(i), b.RawSlot(i)) { return false }
  }
  return true
}

internal class AccessibilityNodeStates {
  shared {
    internal func GetOrAdd(n Node, id AccessibilityId) RetainedAccessibilityNode {
      if let value = n.AccessibilityNodeState { return value }
      let fresh = RetainedAccessibilityNode(id)
      n.AccessibilityNodeState = fresh
      n.HasAccessibilityNodeState = true
      return fresh
    }

    internal func Get(n Node) RetainedAccessibilityNode? -> n.AccessibilityNodeState

    internal func Remove(n Node) {
      if !n.HasAccessibilityNodeState { return }
      n.AccessibilityNodeState = nil
      n.HasAccessibilityNodeState = false
    }
  }
}

internal class AccessibilityButtonNames {
  shared {
    internal func Get(n Node, fingerprint uint64) string? {
      if n.Retired { return nil }
      guard let view = n.AccessibilityNodeState else { return nil }
      return view.HasCachedButtonName && view.CachedButtonNameGeneration == n.MountGeneration
        && view.CachedButtonNameHash == fingerprint ? view.CachedButtonName : nil
    }

    internal func Set(n Node, fingerprint uint64, name string) {
      guard let view = n.AccessibilityNodeState else { return }
      view.CachedButtonName = name
      view.CachedButtonNameHash = fingerprint
      view.CachedButtonNameGeneration = n.MountGeneration
      view.HasCachedButtonName = true
    }
  }
}
