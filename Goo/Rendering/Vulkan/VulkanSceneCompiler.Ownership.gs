package Goo

import System
import System.Collections.Generic
import System.Runtime.CompilerServices

internal partial class VulkanSceneCompiler {
  shared {
    private let retirementGate object = Object()
    private let compilers List[WeakReference[VulkanSceneCompiler]] = List[WeakReference[VulkanSceneCompiler]]()

    private func RegisterCompiler(compiler VulkanSceneCompiler) {
      lock retirementGate {
        for index in 0 ... compilers.Count {
          if compilers[index].TryGetTarget(out var current) {
            if Object.ReferenceEquals(current, compiler) { return }
          } else {
            compilers[index].SetTarget(compiler)
            return
          }
        }
        compilers.Add(WeakReference[VulkanSceneCompiler](compiler))
      }
    }

    internal func RetireNode(node Node) {
      lock retirementGate {
        var index int32
        while index < compilers.Count {
          if compilers[index].TryGetTarget(out var compiler) {
            compiler.ForgetNode(node)
            index++
          } else {
            compilers.RemoveAt(index)
          }
        }
      }
    }
  }

  internal func OwnerId(node Node) uint64 ->
    paintCache.EntryOwnerId(paintCache.ResolveSlot(node, BackdropBlurMaskBit))

  private func ForgetNode(node Node) {
    let slot = paintCache.ForgetNode(node)
    subtreeSliceCache.ForgetSlot(slot)
    textScene?.ForgetNode(node)
  }

  private func MarkUnsupportedNode(node Node) {
    switch node.Kind {
      case NodeKind.Text {
        if textScene == nil {
          MarkUnsupported(node, VulkanSceneUnsupportedKind.Text,
            VulkanSceneUnsupportedField.None,
            VulkanSceneUnsupportedPrimitive.Text)
          unsupportedNodeCount = unsupportedNodeCount + 1
        }
      }
      case NodeKind.Image {
        let source = node.ImageSource
        if source != nil && imageScene == nil {
          MarkUnsupported(node, VulkanSceneUnsupportedKind.Image,
            VulkanSceneUnsupportedField.None,
            VulkanSceneUnsupportedPrimitive.Image)
          unsupportedNodeCount = unsupportedNodeCount + 1
        }
      }
      case NodeKind.Shape {
      }
      case NodeKind.Entry {
        if !TextEntrySupported(node) {
          MarkUnsupported(node, VulkanSceneUnsupportedKind.Entry,
            VulkanSceneUnsupportedField.None,
            VulkanSceneUnsupportedPrimitive.TextEntry)
          unsupportedNodeCount = unsupportedNodeCount + 1
        }
      }
      case NodeKind.Editor {
        if let _ = node.EditorState {
          if !TextEditorSupported(node) {
            MarkUnsupported(node, VulkanSceneUnsupportedKind.Editor,
              VulkanSceneUnsupportedField.None,
              VulkanSceneUnsupportedPrimitive.TextEditor)
            unsupportedNodeCount = unsupportedNodeCount + 1
          }
        }
      }
      case _ { }
    }
  }

  private func MarkUnsupported(kind VulkanSceneUnsupportedKind) {
    unsupportedMask = unsupportedMask | uint32(kind)
    unsupportedPrimitiveCount = unsupportedPrimitiveCount + 1
  }

  private func MarkUnsupported(node Node, kind VulkanSceneUnsupportedKind,
    field VulkanSceneUnsupportedField, primitive VulkanSceneUnsupportedPrimitive) {
      MarkUnsupported(kind)
      RecordUnsupportedDetail(node, field, primitive)
    }

  private func RecordUnsupportedDetail(node Node, field VulkanSceneUnsupportedField,
    primitive VulkanSceneUnsupportedPrimitive) {
      if unsupportedDetailCount >= MaxUnsupportedDetails {
        unsupportedDetailDropped = unsupportedDetailDropped + 1
        return
      }
      if unsupportedDetailCount >= unsupportedDetails.Length {
        let next = Math.Min(MaxUnsupportedDetails, Math.Max(32, unsupportedDetails.Length * 2))
        unsupportedDetails = GrowArray(unsupportedDetails, unsupportedDetailCount, next, 32)
      }
      unsupportedDetails[unsupportedDetailCount] = VulkanSceneUnsupportedDetail{
        OwnerId: OwnerId(node),
        NodeKind: node.Kind,
        Blob: BlobKind(node),
        Field: field,
        Primitive: primitive,
      }
      unsupportedDetailCount = unsupportedDetailCount + 1
    }

  private func BlobKind(node Node) VulkanSceneUnsupportedBlobKind {
    switch node.Kind {
      case NodeKind.Container { return VulkanSceneUnsupportedBlobKind.Container }
      case NodeKind.Button { return VulkanSceneUnsupportedBlobKind.Button }
      case NodeKind.Text { return VulkanSceneUnsupportedBlobKind.Text }
      case NodeKind.Entry { return VulkanSceneUnsupportedBlobKind.TextEntry }
      case NodeKind.Editor { return VulkanSceneUnsupportedBlobKind.TextEditor }
      case NodeKind.Shape { return VulkanSceneUnsupportedBlobKind.Shape }
      case NodeKind.Image { return VulkanSceneUnsupportedBlobKind.Image }
      case _ { return VulkanSceneUnsupportedBlobKind.None }
    }
  }
}
