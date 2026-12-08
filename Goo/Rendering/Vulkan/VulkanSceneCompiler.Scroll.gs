package Goo

import System
import System.Collections.Generic

internal partial class VulkanSceneCompiler {
  private func ScrollsContent(node Node) bool -> node.Kind == NodeKind.Editor
    || node.OverflowX == Overflow.Scroll || node.OverflowY == Overflow.Scroll
    || node.ScrollX != 0.0F || node.ScrollY != 0.0F || Virtualization.State(node) != nil

  private func ScrollTransform(node Node, parentIndex int32, ownerId uint64,
    verticalOnly bool = false) TransformRecord {
    let offset = TransformGeometry.ScrollOffset(node, TransformGeometry.WindowMatrix(node),
      verticalOnly ? 0.0F : node.PlacedScrollX, node.PlacedScrollY)
    return TransformRecord{
      A: 1.0F, D: 1.0F, TX: offset.X, TY: offset.Y,
      ParentIndex: parentIndex, Kind: verticalOnly ? SceneTransformKind.VerticalScrollPlacement
        : SceneTransformKind.ScrollPlacement,
      ScrollOwnerId: ownerId, ScrollPixelX: offset.PixelX, ScrollPixelY: offset.PixelY,
    }
  }

  private func ReplaceScrollTransform(index int32, value TransformRecord) bool {
    let previous = frame.Transforms[index]
    if previous.ScrollPixelX == value.ScrollPixelX && previous.ScrollPixelY == value.ScrollPixelY {
      return false
    }
    frame.Transforms[index] = value
    return true
  }

  private func CompileContentChildren(node Node, context VulkanSceneTraversalContext,
    ownerId uint64, scrolls bool, opacity float32, canPaintEditor bool) {
    CompileContentChildren(node, context, ownerId, scrolls, opacity, canPaintEditor, out _, out _)
  }

  private func CompileContentChildren(node Node, context VulkanSceneTraversalContext,
    ownerId uint64, scrolls bool, opacity float32, canPaintEditor bool,
    out editorChunkStart int32, out editorChunkEnd int32) {
    editorChunkStart = frame.ChunkCount
    editorChunkEnd = editorChunkStart
    let editor = node.Kind == NodeKind.Editor
    if editor && !canPaintEditor { return }
    if !editor && node.Children.Count == 0 { return }
    var childrenContext = context
    var verticalTransform = context.ParentTransformIndex
    let bounds = NodeBounds(node)
    var scrollOffsetX float32 = 0.0F
    var scrollOffsetY float32 = 0.0F
    var verticalOffsetY float32 = 0.0F
    if scrolls {
      frame.SetTransformNodeLimit(Math.Max(lastResult.VisibleNodeCount, visibleNodeCount))
      frame.SetActiveTransform(context.ParentTransformIndex)
      frame.SetActiveClipChain(context.ParentPathClipChainId)
      frame.BeginChunk(ownerId, frameVersion, bounds, true)
      if node.PlacedScrollX != MathF.Truncate(node.PlacedScrollX)
        || node.PlacedScrollY != MathF.Truncate(node.PlacedScrollY) { softwareScrollFractional = true }
      let scrollRecord = ScrollTransform(node, context.ParentTransformIndex, ownerId)
      scrollOffsetX = scrollRecord.TX
      scrollOffsetY = scrollRecord.TY
      childrenContext.ParentTransformIndex = frame.AddTransform(scrollRecord)
      SyncContextTransform(ref childrenContext)
      if editor {
        let verticalRecord = ScrollTransform(node, context.ParentTransformIndex, ownerId, true)
        verticalOffsetY = verticalRecord.TY
        verticalTransform = frame.AddTransform(verticalRecord)
      }
      frame.EndChunk()
    }
    var editorBounds ConservativeBounds
    if editor {
      if node.EditorShowLineNumbers {
        frame.SetActiveTransform(verticalTransform)
        let gutterChunkBounds = ConservativeBounds{
          X: bounds.X,
          Y: bounds.Y + verticalOffsetY,
          Width: bounds.Width,
          Height: bounds.Height,
        }
        frame.BeginChunk(ownerId, frameVersion, gutterChunkBounds, true)
        PaintEditorContent(node, opacity, verticalTransform, true, context.ParentTransformIndex)
        frame.EndChunk()
      }
      editorBounds = TextEditorContentBounds(node)
      if !editorBounds.IsEmpty {
        frame.SetActiveTransform(childrenContext.ParentTransformIndex)
        let contentChunkBounds = ConservativeBounds{
          X: editorBounds.X + scrollOffsetX,
          Y: editorBounds.Y + scrollOffsetY,
          Width: editorBounds.Width,
          Height: editorBounds.Height,
        }
        frame.BeginChunk(ownerId, frameVersion, contentChunkBounds, true)
        childrenContext.ParentRectClipIndex = frame.AddRectClipBegin(RectClipRecord{
          Bounds: editorBounds, TransformIndex: context.ParentTransformIndex,
          ParentIndex: context.ParentRectClipIndex,
        })
        childrenContext.ParentRectClipDepth++
        childrenContext.ActiveClipBounds = IntersectBounds(context.ActiveClipBounds,
          TransformCompilerBounds(editorBounds,
            ResolveCompilerFrameTransform(context.ParentTransformIndex, true)))
        clipCount++
        PaintEditorContent(node, opacity, childrenContext.ParentTransformIndex,
          false, -1, verticalTransform)
        frame.EndChunk()
      }
      editorChunkEnd = frame.ChunkCount
    }
    if !editor || !editorBounds.IsEmpty {
      let children = Stacking.Children(node)
      let blocks = if !editor && Object.ReferenceEquals(children, node.Children) {
        node.SubtreeChildBlocks
      } else { nil }
      if blocks != nil && blocks.Length == ((children.Count + 31) >> 5) {
        let blockCount = blocks.Length
        let parentTransform = childrenContext.ParentWorldTransform
        let identity = childrenContext.ParentTransformIdentity
        let activeClip = childrenContext.ActiveClipBounds
        for b in 0 ... blockCount {
          let blockStart = b << 5
          let blockEnd = Math.Min(children.Count, blockStart + 32)
          let blk = blocks[b]
          if blk.W < 0.0F || blk.H < 0.0F {
            skippedNodeCount += blockEnd - blockStart
            continue
          }
          let blkBounds = ConservativeBounds{ X: blk.X, Y: blk.Y, Width: blk.W, Height: blk.H }
          let worldBlock = identity ? blkBounds : TransformCompilerBounds(blkBounds, parentTransform)
          if DisjointFromClip(worldBlock, activeClip) {
            skippedNodeCount += blockEnd - blockStart
            continue
          }
          for index in blockStart ... blockEnd {
            let child = children[index]
            var childContext = childrenContext
            childContext.SiblingOrdinal = index
            CompileNode(child, childContext)
          }
        }
      } else {
        for index in 0 ... children.Count {
          let child = children[index]
          if child.IsPortal { continue }
          var childContext = childrenContext
          childContext.SiblingOrdinal = index
          if editor && child.EditorSlotBlock {
            childContext.ParentTransformIndex = verticalTransform
            SyncContextTransform(ref childContext)
          }
          CompileNode(child, childContext)
        }
      }
    }
    if editor && !editorBounds.IsEmpty {
      frame.SetActiveTransform(context.ParentTransformIndex)
      frame.BeginChunk(ownerId, frameVersion, bounds, false)
      frame.AddRectClipEnd(RectClipRecord{
        Bounds: editorBounds, TransformIndex: context.ParentTransformIndex,
        ParentIndex: context.ParentRectClipIndex,
      })
      frame.EndChunk()
    }
  }

  private func HasActiveScrollbars(node Node) bool {
    if node.OverflowX != Overflow.Scroll && node.OverflowY != Overflow.Scroll && node.Kind != NodeKind.Editor {
      return false
    }
    return scrollbarAlpha(node, true) > 0.0F || scrollbarAlpha(node, false) > 0.0F
  }

  private func EmitScrollbarBox(rect Rect, radius float32, color Color, opacity float32, transformIndex int32) bool {
    if rect.W <= 0.0F || rect.H <= 0.0F || color.A == uint8(0) || opacity <= 0.0F { return false }
    let box = ConservativeBounds{ X: rect.X, Y: rect.Y, Width: rect.W, Height: rect.H }
    let clampedRadius = MathF.Min(radius, MathF.Min(rect.W, rect.H) * 0.5F)
    if clampedRadius > 0.0F {
      frame.AddRoundedBox(RoundedBoxRecord{
        Bounds: box,
        RadiusTopLeft: clampedRadius,
        RadiusTopRight: clampedRadius,
        RadiusBottomRight: clampedRadius,
        RadiusBottomLeft: clampedRadius,
        Color: color.ToPackedRgba(),
        Opacity: opacity,
        TransformIndex: transformIndex,
      })
    } else {
      frame.AddSolidBox(SolidBoxRecord{
        Bounds: box,
        Color: color.ToPackedRgba(),
        Opacity: opacity,
        TransformIndex: transformIndex,
      })
    }
    return true
  }

  private func EmitScrollbarAxis(node Node, vertical bool, ownerOpacity float32, transformIndex int32) bool {
    let alpha = scrollbarAlpha(node, vertical)
    if alpha <= 0.0F { return false }
    guard let descriptor = effectiveScrollbar(node, vertical) else { return false }
    var geometry ScrollThumbGeometry
    let ok = if vertical { verticalScrollThumb(node, out geometry) } else { horizontalScrollThumb(node, out geometry) }
    if !ok { return false }
    let activity = ScrollActivityStates.TryGet(node)
    let axisState = vertical ? activity?.Vertical : activity?.Horizontal
    let hovered = axisState?.Hovered == true
    let pressed = axisState?.ThumbPressed == true
    let effOpacity = ownerOpacity * alpha
    let trackColor = hovered ? (descriptor.TrackHoverColor ?? descriptor.TrackColor) : descriptor.TrackColor
    let trackRadius = float32(descriptor.Radius ?? (descriptor.Thickness * 0.5))
    let emittedTrack = EmitScrollbarBox(geometry.TrackBounds, trackRadius, trackColor, effOpacity, transformIndex)

    var thumbRect = geometry.Bounds
    if let explicitThumb = descriptor.ThumbThickness {
      let thumbW = MathF.Min(float32(explicitThumb), vertical ? thumbRect.W : thumbRect.H)
      if vertical {
        thumbRect.X = thumbRect.X + (thumbRect.W - thumbW) * 0.5F
        thumbRect.W = thumbW
      } else {
        thumbRect.Y = thumbRect.Y + (thumbRect.H - thumbW) * 0.5F
        thumbRect.H = thumbW
      }
    }
    let thumbColor = if pressed {
      descriptor.ThumbActiveColor ?? descriptor.ThumbHoverColor ?? descriptor.ThumbColor
    } else if hovered {
      descriptor.ThumbHoverColor ?? descriptor.ThumbColor
    } else {
      descriptor.ThumbColor
    }
    let thumbThickness = descriptor.ThumbThickness ?? descriptor.Thickness
    let thumbRadius = float32(descriptor.Radius ?? (thumbThickness * 0.5))
    let emittedThumb = EmitScrollbarBox(thumbRect, thumbRadius, thumbColor, effOpacity, transformIndex)
    return emittedTrack || emittedThumb
  }

  private func CompileScrollbars(
    node Node,
    ownerId uint64,
    bounds ConservativeBounds,
    context VulkanSceneTraversalContext,
    transform VulkanSceneTransformState,
    activePathClipChainId int32,
    ownerClipIndex int32,
    ownerOpacity float32,
    out hadVisualDraws bool) int32 {
      hadVisualDraws = false
      if !HasActiveScrollbars(node) { return -1 }
      let parentClipIndex = ownerClipIndex >= 0 ? ownerClipIndex : context.ParentRectClipIndex
      frame.SetActiveClipChain(activePathClipChainId)
      frame.SetActiveTransform(transform.Index)
      let scrollbarChunk = frame.BeginChunk(ownerId, frameVersion, bounds, true)
      let _ = frame.AddRectClipBegin(RectClipRecord{
        Bounds: bounds, TransformIndex: transform.Index, ParentIndex: parentClipIndex,
      })
      clipCount = clipCount + 1
      let emittedH = EmitScrollbarAxis(node, false, ownerOpacity, transform.Index)
      let emittedV = EmitScrollbarAxis(node, true, ownerOpacity, transform.Index)
      hadVisualDraws = emittedH || emittedV
      frame.AddRectClipEnd(RectClipRecord{
        Bounds: bounds, TransformIndex: transform.Index, ParentIndex: parentClipIndex,
      })
      frame.EndChunk()
      frame.SetActiveClipChain(context.ParentPathClipChainId)
      return scrollbarChunk
    }
}
