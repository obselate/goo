package Goo

import System
import System.Collections.Generic

internal partial class VulkanSceneCompiler {
  private func ValidateViewport(width float32, height float32) {
    if !finiteVulkanSceneValue(width) || !finiteVulkanSceneValue(height) || width < 0.0F || height < 0.0F {
      throw ArgumentOutOfRangeException("viewport")
    }
  }

  private func NodeBounds(node Node) ConservativeBounds {
    let rect = node.Rect
    return ConservativeBounds{
      X: finiteVulkanSceneValue(rect.X) ? rect.X : 0.0F,
      Y: finiteVulkanSceneValue(rect.Y) ? rect.Y : 0.0F,
      Width: finiteVulkanSceneValue(rect.W) && rect.W > 0.0F ? rect.W : 0.0F,
      Height: finiteVulkanSceneValue(rect.H) && rect.H > 0.0F ? rect.H : 0.0F,
    }
  }

  private func EffectiveOpacity(parent float32, value float64) float32 {
    if !finiteVulkanSceneValue(parent) || Double.IsNaN(value) || Double.IsInfinity(value) { return 0.0F }
    let local = float32(value)
    if !finiteVulkanSceneValue(local) || local <= 0.0F || parent <= 0.0F { return 0.0F }
    return Math.Clamp(parent * MathF.Min(local, 1.0F), 0.0F, 1.0F)
  }

  private func BlendModeSupported(value BlendMode) bool {
    let ordinal = int32(value)
    return ordinal >= int32(BlendMode.Normal) && ordinal <= int32(BlendMode.Luminosity)
  }

  private func AddNodeTransform(node Node, parentIndex int32) VulkanSceneTransformState {
    if !node.HasVisualTransform {
      return VulkanSceneTransformState{ Index: parentIndex, AxisAligned: true }
    }
    let matrix = TransformGeometry.Matrix(node)
    let record = TransformRecord{
      A: matrix.A, B: matrix.B, C: matrix.C, D: matrix.D,
      TX: matrix.TX, TY: matrix.TY, ParentIndex: parentIndex,
    }
    frame.SetTransformNodeLimit(Math.Max(lastResult.VisibleNodeCount, visibleNodeCount))
    return VulkanSceneTransformState{
      Index: frame.AddTransform(record),
      AxisAligned: matrix.B == 0.0F && matrix.C == 0.0F,
    }
  }

  private func RecordUnsupportedFields(node Node, bounds ConservativeBounds) {
    if node.HasBackgroundImageState {
      let source = BackgroundImageLayouts.Source(node)
      if source != nil && imageScene == nil {
        RecordUnsupportedDetail(node, VulkanSceneUnsupportedField.BackgroundImageSource,
          VulkanSceneUnsupportedPrimitive.BackgroundImage)
        if node.BackgroundImageFit != ContentFit.Cover {
          RecordUnsupportedDetail(node, VulkanSceneUnsupportedField.BackgroundImageFit,
            VulkanSceneUnsupportedPrimitive.BackgroundImage)
        }
      }
    }
    if node.BlendMode != BlendMode.Normal
      && (!blendModeSupported || !BlendModeSupported(node.BlendMode)) {
        RecordUnsupportedDetail(node, VulkanSceneUnsupportedField.BlendMode,
          VulkanSceneUnsupportedPrimitive.Blend)
      }
    if node.HasTextStrokeState {
      let width = node.TextStrokeWidth
      if width.HasMagnitude
        && (width.Unit != LengthUnit.Px || width.PxValue > VulkanTextScene.MaximumStrokeWidth)
        && node.TextStrokeColor.A > uint8(0) {
          RecordUnsupportedDetail(node, VulkanSceneUnsupportedField.TextStrokeWidth,
            VulkanSceneUnsupportedPrimitive.TextStroke)
        }
    }
    if node.Kind != NodeKind.Text && node.Kind != NodeKind.Entry && node.Kind != NodeKind.Editor
      && node.TextDecoration != TextDecoration.None {
        RecordUnsupportedDetail(node, VulkanSceneUnsupportedField.TextDecoration,
          VulkanSceneUnsupportedPrimitive.Text)
      }
    if node.Kind == NodeKind.Text && PassiveTextPresentations.Read(node) != nil {
      RecordUnsupportedRichTextFields(node)
    }
    if node.BorderStyle != BorderStyle.Solid && node.BorderStyle != BorderStyle.Dashed
      && node.BorderStyle != BorderStyle.Dotted && HasBorderWidth(node, bounds) {
        RecordUnsupportedDetail(node, VulkanSceneUnsupportedField.BorderStyle,
          VulkanSceneUnsupportedPrimitive.Border)
      }
    if node.Kind == NodeKind.Image {
      if node.ImageSource != nil && imageScene == nil {
        RecordUnsupportedDetail(node, VulkanSceneUnsupportedField.ImageSource,
          VulkanSceneUnsupportedPrimitive.Image)
        if node.ImageFit != ContentFit.Contain {
          RecordUnsupportedDetail(node, VulkanSceneUnsupportedField.ImageFit,
            VulkanSceneUnsupportedPrimitive.Image)
        }
      }
    } else if node.Kind == NodeKind.Editor && node.EditorState != nil {
      RecordUnsupportedEditorTextFields(node)
    }
  }

  private func HasExcessiveNodeStroke(node Node) bool ->
    node.TextStrokeWidth.PxValue > VulkanTextScene.MaximumStrokeWidth && node.TextStrokeColor.A > uint8(0)

  private func RecordUnsupportedRichTextFields(node Node) {
    if HasExcessiveNodeStroke(node) { return }
    guard let rich = TextLayouts.For(node, BoxGeometry.ContentWidth(node)).Rich else { return }
    for line in rich.Lines {
      for run in line.Runs {
        if run.Style.StrokeWidth > VulkanTextScene.MaximumStrokeWidth && run.Style.StrokeColor.A > uint8(0) {
          RecordUnsupportedDetail(node, VulkanSceneUnsupportedField.TextStrokeWidth,
            VulkanSceneUnsupportedPrimitive.TextStroke)
          return
        }
      }
    }
  }

  private func RecordUnsupportedEditorTextFields(node Node) {
    if HasExcessiveNodeStroke(node) { return }
    let layout = TextEditorLayouts.For(node, BoxGeometry.ContentWidth(node), BoxGeometry.ContentHeight(node))
    for lineIndex in 0 ... layout.Lines.Count {
      let line = layout.Lines[lineIndex]
      for runIndex in 0 ... line.Runs.Count {
        let style = line.Runs[runIndex].Style
        if style.StrokeWidth > VulkanTextScene.MaximumStrokeWidth && style.StrokeColor.A > uint8(0) {
          RecordUnsupportedDetail(node, VulkanSceneUnsupportedField.TextStrokeWidth,
            VulkanSceneUnsupportedPrimitive.TextStroke)
          return
        }
      }
    }
  }

  private func HasVisibleTextShadow(shadows []?BoxShadow) bool {
    let count = textShadowCount(shadows)
    for index in 0 ... count {
      if textShadowAt(shadows, index).Color.A > uint8(0) { return true }
    }
    return false
  }

  private func CheckRunColorEffects(
    node Node, shadows []?BoxShadow, strokeWidth float32, strokeColor Color,
    ref shadow bool, ref stroke bool) bool {
      if !shadow && HasVisibleTextShadow(shadows) {
        RecordUnsupportedDetail(node, VulkanSceneUnsupportedField.TextShadows,
          VulkanSceneUnsupportedPrimitive.TextShadow)
        shadow = true
      }
      if !stroke && strokeWidth > 0.0F && strokeColor.A > uint8(0) {
        RecordUnsupportedDetail(node, VulkanSceneUnsupportedField.TextStrokeWidth,
          VulkanSceneUnsupportedPrimitive.TextStroke)
        stroke = true
      }
      return shadow && stroke
    }

  private func RecordColorEffectsSkipped(node Node) {
    var shadow = false
    var stroke = false
    if node.HasTextShadowState && HasVisibleTextShadow(node.TextShadows) {
      RecordUnsupportedDetail(node, VulkanSceneUnsupportedField.TextShadows,
        VulkanSceneUnsupportedPrimitive.TextShadow)
      shadow = true
    }
    if node.HasTextStrokeState && node.TextStrokeWidth.Unit == LengthUnit.Px
      && node.TextStrokeWidth.PxValue > 0.0F && node.TextStrokeColor.A > uint8(0) {
        RecordUnsupportedDetail(node, VulkanSceneUnsupportedField.TextStrokeWidth,
          VulkanSceneUnsupportedPrimitive.TextStroke)
        stroke = true
      }
    if shadow && stroke { return }
    if node.Kind == NodeKind.Text {
      if let rich = TextLayouts.For(node, BoxGeometry.ContentWidth(node)).Rich {
        for line in rich.Lines {
          for run in line.Runs {
            let style = run.Style
            if CheckRunColorEffects(node, style.Shadows, style.StrokeWidth, style.StrokeColor, ref shadow, ref stroke) {
              return
            }
          }
        }
      }
    } else if node.Kind == NodeKind.Editor {
      let layout = TextEditorLayouts.For(node, BoxGeometry.ContentWidth(node), BoxGeometry.ContentHeight(node))
      for lineIndex in 0 ... layout.Lines.Count {
        let line = layout.Lines[lineIndex]
        for runIndex in 0 ... line.Runs.Count {
          let style = line.Runs[runIndex].Style
          if CheckRunColorEffects(node, style.Shadows, style.StrokeWidth, style.StrokeColor, ref shadow, ref stroke) {
            return
          }
        }
      }
    }
  }

  private func TextEntrySupported(node Node) bool -> textScene != nil
  private func TextEditorSupported(node Node) bool -> node.EditorState != nil && textScene != nil

  private func HasBorderWidth(node Node, bounds ConservativeBounds) bool {
    let basis = MinDimension(bounds)
    return ResolveLength(node.BorderTopWidth, basis) > 0.0F
      || ResolveLength(node.BorderRightWidth, basis) > 0.0F
      || ResolveLength(node.BorderBottomWidth, basis) > 0.0F
      || ResolveLength(node.BorderLeftWidth, basis) > 0.0F
  }

  private func PaintNodeBackground(node Node, bounds ConservativeBounds,
    opacity float32, transformIndex int32, clipOwnsOuterCoverage bool = false,
    paintOuterShadow bool = true) {
      if paintOuterShadow { PaintBoxShadows(node, bounds, opacity, transformIndex, false) }
      if let gradient = node.BackgroundGradient {
        PaintGradient(node, gradient, bounds, opacity, transformIndex, clipOwnsOuterCoverage)
      } else {
        PaintSolid(node.BackgroundColor, node, bounds, opacity, transformIndex, clipOwnsOuterCoverage)
      }
      imageScene?.Emit(frame, bounds, BackgroundImageLayouts.Binding(node),
        node.BackgroundImageFit, opacity, transformIndex)
      if node.Kind != NodeKind.Image {
        PaintBoxShadows(node, bounds, opacity, transformIndex, true)
      }
    }

  private func FinishTextEmit(
    renderer VulkanTextScene, node Node, emitted bool,
    kind VulkanSceneUnsupportedKind, primitive VulkanSceneUnsupportedPrimitive) {
      if renderer.ConsumeColorEffectSkipped() { RecordColorEffectsSkipped(node) }
      if renderer.ConsumeColorGlyphFallback() {
        RecordUnsupportedDetail(node, VulkanSceneUnsupportedField.Content, primitive)
      }
      if !emitted && !renderer.ConsumePublicationPending() {
        MarkUnsupported(node, kind, VulkanSceneUnsupportedField.Content, primitive)
        unsupportedNodeCount++
      }
    }

  private func PaintNode(
    node Node,
    ownerId uint64,
    bounds ConservativeBounds,
    opacity float32,
    transformIndex int32,
    axisAligned bool,
    clipDepth int32,
    shapePaintClip bool,
    shapePaintParentChainId int32,
    contentPathClipChainId int32,
    activeClipBounds ConservativeBounds,
    shapeGeometry ResolvedShapeGeometry,
    out textComplete bool) {
      textComplete = node.Kind != NodeKind.Text
      if node.HasVectorState {
        PaintVectorAsset(node, ownerId, bounds, opacity, transformIndex, contentPathClipChainId, activeClipBounds)
        return
      }
      if node.Kind == NodeKind.Shape {
        if node.ShapePainterDraw != nil {
          PaintPainterShape(node, bounds, opacity, transformIndex, shapePaintParentChainId)
          return
        }
        let outline = ShapeGeometry.Stroke(node, shapeGeometry)
        PaintShapeBoxShadows(node, bounds, opacity, transformIndex, shapeGeometry, outline, false)
        PaintShape(node, bounds, opacity, transformIndex, shapeGeometry, outline, shapePaintClip, shapePaintParentChainId)
        PaintShapeBoxShadows(node, bounds, opacity, transformIndex, shapeGeometry, outline, true)
        return
      }
      if node.Kind == NodeKind.Image {
        if let scene = imageScene {
          frame.SetActiveClipChain(contentPathClipChainId)
          if node.HasGpuSurfaceState {
            scene.EmitGpuSurface(frame, bounds, GpuSurfaceLayouts.Binding(node), node.ImageFit, opacity, transformIndex)
          } else {
            scene.Emit(frame, bounds, ImageLayouts.Binding(node), node.ImageFit, opacity, transformIndex)
          }
          frame.SetActiveClipChain(shapePaintParentChainId)
        }
      }
      frame.SetActiveClipChain(contentPathClipChainId)
      if node.Kind == NodeKind.Text {
        if let renderer = textScene {
          var fadeClipChainId = -1
          if node.TextTrimming == TextTrimming.Fade {
            let fadeClip = ResolveTextTrimmingFadeClip(node, transformIndex, contentPathClipChainId)
            if fadeClip.Emitted {
              fadeClipChainId = fadeClip.ChainIndex
              pathClipCount = pathClipCount + 1
            }
          }
          var complete bool
          let emitted = renderer.Emit(frame, node, opacity, transformIndex, out complete,
            baseClipChainId: contentPathClipChainId, fadeClipChainId: fadeClipChainId)
          textComplete = emitted && complete
          FinishTextEmit(renderer, node, emitted, VulkanSceneUnsupportedKind.Text, VulkanSceneUnsupportedPrimitive.Text)
        }
      } else if node.Kind == NodeKind.Entry {
        if let renderer = textScene {
          if TextClipSupported(node, clipDepth) {
            let emitted = renderer.Emit(frame, node, opacity, transformIndex)
            FinishTextEmit(renderer, node, emitted, VulkanSceneUnsupportedKind.Entry, VulkanSceneUnsupportedPrimitive.TextEntry)
          }
        }
      }
      frame.SetActiveClipChain(shapePaintParentChainId)
    }

  private func PaintEditorContent(node Node, opacity float32, transformIndex int32,
    lineNumbers bool = false, viewportTransformIndex int32 = -1, verticalTransformIndex int32 = -1) {
    guard let renderer = textScene else { return }
    let emitted = lineNumbers
      ? renderer.EmitEditorLineNumbers(frame, node, opacity, transformIndex, viewportTransformIndex)
      : renderer.Emit(frame, node, opacity, transformIndex, verticalTransformIndex)
    FinishTextEmit(renderer, node, emitted, VulkanSceneUnsupportedKind.Editor, VulkanSceneUnsupportedPrimitive.TextEditor)
  }

  private func TryEmitShapeBand(
    path VectorPath, forStroke bool, bounds ConservativeBounds,
    stroke PathStrokeStyle, includeCurveCount bool, fillColor uint32, fillRule uint32,
    opacity float32, mapping PathMapping, transformIndex int32) {
      if path.CommandCount == 0 { return }
      guard let encoding = PathBandEncoder.EnsureEncoded(path, forStroke: forStroke) else { return }
      let baseWord = frame.GetOrAddPath(encoding)
      frame.AddAnalyticPathBand(AnalyticPathBandRecord{
        Bounds: bounds,
        Encoding: encoding,
        GeometryRevision: encoding.GeometryRevision,
        AtlasWordOffset: baseWord,
        AtlasWordCount: uint32(encoding.WordCount),
        CurveCount: includeCurveCount ? uint32(encoding.CurveCount) : 0u,
        Stroke: stroke,
        FillColor: fillColor,
        FillRule: fillRule,
        Opacity: opacity,
        ScaleX: mapping.ScaleX,
        ScaleY: mapping.ScaleY,
        TranslateX: mapping.TranslateX,
        TranslateY: mapping.TranslateY,
        TransformIndex: transformIndex,
      })
    }

  private func PaintPainterShape(
    node Node,
    bounds ConservativeBounds,
    opacity float32,
    transformIndex int32,
    parentChainId int32) {
      if bounds.IsEmpty || opacity <= 0.0F { return }
      guard let painter = ShapeGeometry.EnsurePainter(node, Rect{ X: bounds.X, Y: bounds.Y, W: bounds.Width, H: bounds.Height }) else { return }
      let cmds = painter.Commands
      if cmds.Count == 0 { return }
      let left = resolveEdgePadding(node, PhysicalEdge.Left, bounds.Width)
      let top = resolveEdgePadding(node, PhysicalEdge.Top, bounds.Width)
      let contentX = bounds.X + left
      let contentY = bounds.Y + top
      var activeTransformIndex = transformIndex
      var activeClipChainId = parentChainId
      var clipStack List[int32]? = nil
      var transformStack List[int32]? = nil
      frame.SetActiveClipChain(activeClipChainId)
      for i in 0 ... cmds.Count {
        let cmd = cmds[i]
        switch cmd.Kind {
          case PainterCommandKind.ClipRectBegin {
            let stack = clipStack ?? List[int32](4)
            clipStack = stack
            stack.Add(activeClipChainId)
            let clipBounds = ConservativeBounds{
              X: contentX + cmd.BoundsX, Y: contentY + cmd.BoundsY,
              Width: MathF.Max(0.0F, cmd.BoundsW), Height: MathF.Max(0.0F, cmd.BoundsH),
            }
            if TryResolvePathClipParentDepth(activeClipChainId, out var parentDepth) {
              var key = MixPathHash(PathHashOffset, uint64(i + 1) * 1315423911uL)
              key = MixPathHash(key, uint64(uint32(BitConverter.SingleToInt32Bits(clipBounds.X))))
              key = MixPathHash(key, uint64(uint32(BitConverter.SingleToInt32Bits(clipBounds.Y))))
              key = MixPathHash(key, uint64(uint32(BitConverter.SingleToInt32Bits(clipBounds.Width))))
              key = MixPathHash(key, uint64(uint32(BitConverter.SingleToInt32Bits(clipBounds.Height))))
              key = MixPathHash(key, uint64(uint32(BitConverter.SingleToInt32Bits(cmd.ClipRadius))))
              let r = MathF.Min(cmd.ClipRadius, MathF.Min(clipBounds.Width, clipBounds.Height) * 0.5F)
              let clip = PublishAnalyticBoxClip(activeClipChainId, parentDepth, key, clipBounds,
                r, r, r, r, activeTransformIndex)
              if clip.Emitted {
                activeClipChainId = clip.ChainIndex
                frame.SetActiveClipChain(activeClipChainId)
              }
            }
            continue
          }
          case PainterCommandKind.ClipPathBegin {
            let stack = clipStack ?? List[int32](4)
            clipStack = stack
            stack.Add(activeClipChainId)
            if cmd.Path.CommandCount > 0 && TryResolvePathClipParentDepth(activeClipChainId, out var parentDepth) {
              let deviceScale = PathDeviceScale(activeTransformIndex)
              let drawPath = if deviceScale > 0.0F { PathGeometry.ForDrawing(cmd.Path, deviceScale) } else { cmd.Path }
              let geom = PathGeometry.For(drawPath)
              if geom.HasFillContour {
                if let encoding = PathBandEncoder.EnsureEncoded(drawPath) {
                  let mapping = PathMapping{ Valid: true, ScaleX: 1.0F, ScaleY: 1.0F, TranslateX: contentX, TranslateY: contentY }
                  let mappedBounds = MappedPathBounds(
                    ConservativeBounds{ X: geom.MinX, Y: geom.MinY, Width: geom.MaxX - geom.MinX, Height: geom.MaxY - geom.MinY },
                    mapping).Inflate(1.0F)
                  let clipBounds = mappedBounds.IsEmpty ? bounds : mappedBounds
                  var key = ClipContentKey(node, drawPath, ContentFit.Fill, uint32(cmd.FillRule), clipBounds, activeTransformIndex)
                  key = MixPathHash(key, uint64(i + 1) * 1315423911uL)
                  let clip = PublishPathClip(activeClipChainId, parentDepth, key, encoding,
                    clipBounds, mapping, ContentFit.Fill, uint32(cmd.FillRule), activeTransformIndex)
                  if clip.Emitted {
                    activeClipChainId = clip.ChainIndex
                    frame.SetActiveClipChain(activeClipChainId)
                  }
                }
              }
            }
            continue
          }
          case PainterCommandKind.ClipEnd {
            if let stack = clipStack && stack.Count > 0 {
              activeClipChainId = stack[stack.Count - 1]
              stack.RemoveAt(stack.Count - 1)
              frame.SetActiveClipChain(activeClipChainId)
            }
            continue
          }
          case PainterCommandKind.TransformBegin {
            let stack = transformStack ?? List[int32](4)
            transformStack = stack
            stack.Add(activeTransformIndex)
            let t = cmd.TransformValue
            let rad = t.Rotate * Math.PI / 180.0
            let cosR = float32(Math.Cos(rad))
            let sinR = float32(Math.Sin(rad))
            let tanX = float32(Math.Tan(t.SkewX * Math.PI / 180.0))
            let tanY = float32(Math.Tan(t.SkewY * Math.PI / 180.0))
            let sx = float32(t.Scale * t.ScaleX)
            let sy = float32(t.Scale * t.ScaleY)
            let a = (cosR - sinR * tanY) * sx
            let b = (sinR + cosR * tanY) * sx
            let c = (cosR * tanX - sinR) * sy
            let d = (sinR * tanX + cosR) * sy
            let ox = contentX + cmd.OriginX
            let oy = contentY + cmd.OriginY
            let tx = t.TranslateX.Unit == LengthUnit.Percent ? t.TranslateX.Value * 0.01F * bounds.Width : t.TranslateX.PxValue
            let ty = t.TranslateY.Unit == LengthUnit.Percent ? t.TranslateY.Value * 0.01F * bounds.Height : t.TranslateY.PxValue
            let rec = TransformRecord{
              A: a, B: b, C: c, D: d,
              TX: ox + tx - a * ox - c * oy,
              TY: oy + ty - b * ox - d * oy,
              ParentIndex: activeTransformIndex,
            }
            painterTransformCount++
            frame.SetTransformNodeLimit(Math.Max(lastResult.VisibleNodeCount, visibleNodeCount) + painterTransformCount)
            activeTransformIndex = frame.AddTransform(rec)
            continue
          }
          case PainterCommandKind.TransformEnd {
            if let stack = transformStack && stack.Count > 0 {
              activeTransformIndex = stack[stack.Count - 1]
              stack.RemoveAt(stack.Count - 1)
            }
            continue
          }
          case PainterCommandKind.Text {
            let cmdOpacity = opacity * cmd.Opacity
            if cmdOpacity > 0.0F && cmd.ResourceIndex >= 0 {
              if let renderer = textScene {
                let textNode = painter.TextNodeAt(cmd.ResourceIndex)
                var complete bool
                let emitted = renderer.Emit(frame, textNode, cmdOpacity, activeTransformIndex, out complete)
                FinishTextEmit(renderer, node, emitted, VulkanSceneUnsupportedKind.Text, VulkanSceneUnsupportedPrimitive.Text)
              }
            }
            continue
          }
          case PainterCommandKind.Image {
            let cmdOpacity = opacity * cmd.Opacity
            if cmdOpacity > 0.0F && cmd.ResourceIndex >= 0 {
              if let scene = imageScene {
                let dest = ConservativeBounds{
                  X: contentX + cmd.BoundsX, Y: contentY + cmd.BoundsY,
                  Width: cmd.BoundsW, Height: cmd.BoundsH,
                }
                let srcRect ConservativeBounds? = if cmd.HasSourceRect {
                  ConservativeBounds{ X: cmd.SourceX, Y: cmd.SourceY, Width: cmd.SourceW, Height: cmd.SourceH }
                } else { nil }
                scene.Emit(frame, dest, painter.ImageBindingAt(cmd.ResourceIndex), cmd.Fit,
                  cmdOpacity, activeTransformIndex, srcRect)
              }
            }
            continue
          }
          case _ { }
        }
        let cmdOpacity = opacity * cmd.Opacity
        if cmdOpacity <= 0.0F || cmd.Path.CommandCount == 0 { continue }
        let deviceScale = PathDeviceScale(activeTransformIndex)
        let mapping = if cmd.HasCustomBounds {
          PathGeometry.Map(cmd.Path, cmd.Fit, contentX + cmd.BoundsX, contentY + cmd.BoundsY, cmd.BoundsW, cmd.BoundsH)
        } else {
          PathMapping{ Valid: true, ScaleX: 1.0F, ScaleY: 1.0F, TranslateX: contentX, TranslateY: contentY }
        }
        if !mapping.Valid { continue }
        let drawPath = if deviceScale > 0.0F {
          PathGeometry.ForDrawing(cmd.Path, deviceScale * MathF.Max(MathF.Abs(mapping.ScaleX), MathF.Abs(mapping.ScaleY)))
        } else { cmd.Path }
        if drawPath.CommandCount == 0 { continue }
        let geom = PathGeometry.For(drawPath)
        let mappedBounds = MappedPathBounds(
          ConservativeBounds{ X: geom.MinX, Y: geom.MinY, Width: geom.MaxX - geom.MinX, Height: geom.MaxY - geom.MinY },
          mapping).Inflate(1.0F)
        let cmdBounds = mappedBounds.IsEmpty ? bounds : unionVulkanSceneBounds(bounds, mappedBounds)
        if let fill = cmd.Fill {
          if let gradient = fill.Gradient {
            if geom.HasFillContour && TryResolvePathClipParentDepth(activeClipChainId, out var parentDepth) {
              if let encoding = PathBandEncoder.EnsureEncoded(drawPath) {
                var key = ClipContentKey(node, drawPath, ContentFit.Fill, uint32(cmd.FillRule), cmdBounds, activeTransformIndex)
                key = MixPathHash(key, uint64(i + 1) * 1315423911uL)
                let clip = PublishPathClip(activeClipChainId, parentDepth, key, encoding,
                  cmdBounds, mapping, ContentFit.Fill, uint32(cmd.FillRule), activeTransformIndex)
                if clip.Emitted {
                  frame.SetActiveClipChain(clip.ChainIndex)
                  PaintGradient(node, gradient, cmdBounds, cmdOpacity, activeTransformIndex, paintBounds: cmdBounds)
                  frame.SetActiveClipChain(activeClipChainId)
                }
              }
            }
          } else {
            let color = fill.IsCurrentColor
              ? node.Color.WithOpacity(float64(node.Color.A01 * fill.Color.A01))
              : fill.Color
            if color.A > uint8(0) {
              TryEmitShapeBand(drawPath, false, cmdBounds, PathStrokeStyle{}, false,
                color.ToPackedRgba(), uint32(cmd.FillRule), cmdOpacity, mapping, activeTransformIndex)
            }
          }
        }
        if let stroke = cmd.Stroke && stroke.Width > 0.0 {
          let strokeColor = stroke.Paint.IsCurrentColor
            ? node.Color.WithOpacity(float64(node.Color.A01 * stroke.Paint.Color.A01))
            : stroke.Paint.Color
          if strokeColor.A > uint8(0) {
            let sw = float32(stroke.Width)
            let extent = resolveShapeStrokeExtent(sw, stroke.Join, float32(stroke.MiterLimit), stroke.Cap)
            if stroke.VectorEffect == VectorEffect.NonScalingStroke {
              let style = PathStrokeStyle{
                Width: sw, Cap: stroke.Cap, Join: stroke.Join,
                MiterLimit: float32(stroke.MiterLimit), Start: 0.0F, End: 1.0F, Dashes: stroke.InternalDashes,
              }
              TryEmitShapeBand(drawPath, true, cmdBounds.Inflate(extent), style, true,
                strokeColor.ToPackedRgba(), 0u, cmdOpacity, mapping, activeTransformIndex)
            } else {
              let outline = PathStrokeCache.Shared.Resolve(drawPath, mapping, sw,
                stroke.Cap, stroke.Join, float32(stroke.MiterLimit), stroke.InternalDashes, 0.0, 1.0)
              if outline.CommandCount != 0 {
                let scaleExtent = extent * MathF.Max(MathF.Abs(mapping.ScaleX), MathF.Abs(mapping.ScaleY))
                TryEmitShapeBand(outline, false, cmdBounds.Inflate(scaleExtent), PathStrokeStyle{}, true,
                  strokeColor.ToPackedRgba(), 0u, cmdOpacity, mapping, activeTransformIndex)
              }
            }
          }
        }
      }
      frame.SetActiveClipChain(parentChainId)
    }

  private func PaintShape(
    node Node,
    bounds ConservativeBounds,
    opacity float32,
    transformIndex int32,
    geometry ResolvedShapeGeometry,
    outline VectorPath,
    shapePaintClip bool,
    shapePaintParentChainId int32) {
      let hasBackgroundImage = node.HasBackgroundImageState && BackgroundImageLayouts.Source(node) != nil
      let fillColor = node.EffectiveShapeFillColor()
      let fillGradient = node.ShapeFillGradient
      let fillVisible = fillColor.A > uint8(0) || fillGradient != nil || hasBackgroundImage
      let strokeVisible = geometry.StrokeVisible
      if bounds.IsEmpty || opacity <= 0.0F || (!fillVisible && !strokeVisible) || node.ShapePath.CommandCount == 0 {
        return
      }
      let mapping = geometry.Mapping
      let shapePath = geometry.Path
      if !mapping.Valid || shapePath.CommandCount == 0 { return }
      let needsStrokeBands = strokeVisible && node.ShapeVectorEffect == VectorEffect.NonScalingStroke
      if shapePaintClip {
        if let gradient = fillGradient {
          let maskIndex = frame.ClipChains[frame.ActiveClipChainId].MaskIndex
          let coverage = maskIndex >= 0 ? frame.ClipMasks[maskIndex].Bounds : bounds
          PaintGradient(node, gradient, bounds, opacity, transformIndex, paintBounds: coverage)
        } else {
          PaintSolid(fillColor, node, bounds, opacity, transformIndex)
        }
        imageScene?.Emit(frame, bounds, BackgroundImageLayouts.Binding(node),
          node.BackgroundImageFit, opacity, transformIndex)
        frame.SetActiveClipChain(shapePaintParentChainId)
      } else if fillVisible && fillGradient == nil && !hasBackgroundImage {
        TryEmitShapeBand(shapePath, needsStrokeBands, bounds, PathStrokeStyle{}, false,
          fillColor.ToPackedRgba(), uint32(node.ShapeFillRule), opacity, mapping, transformIndex)
      }
      if strokeVisible {
        let strokeSource = node.ShapeVectorEffect == VectorEffect.NonScalingStroke ? shapePath : outline
        TryEmitShapeBand(strokeSource, needsStrokeBands, bounds.Inflate(geometry.StrokeExtent),
          ShapeGeometry.StrokeStyle(node), true, node.EffectiveShapeStrokeColor().ToPackedRgba(), 0u,
          opacity, mapping, transformIndex)
      }
    }

  private func TextClipSupported(node Node, clipDepth int32) bool {
    if clipDepth < MaxRectClipDepth { return true }
    MarkTextClipUnsupported(node, VulkanSceneUnsupportedPrimitive.RectClipDepth)
    return false
  }

  private func MarkTextClipUnsupported(node Node, primitive VulkanSceneUnsupportedPrimitive) {
    if node.Kind == NodeKind.Entry {
      MarkUnsupported(node, VulkanSceneUnsupportedKind.Entry, VulkanSceneUnsupportedField.Content, primitive)
      unsupportedNodeCount++
    } else if node.Kind == NodeKind.Editor {
      MarkUnsupported(node, VulkanSceneUnsupportedKind.Editor, VulkanSceneUnsupportedField.Content, primitive)
      unsupportedNodeCount++
    }
  }

  private func ValidShadowGeometry(shadow BoxShadow) bool ->
    finiteVulkanSceneValue(float32(shadow.OffsetX))
      && finiteVulkanSceneValue(float32(shadow.OffsetY))
      && finiteVulkanSceneValue(float32(shadow.Blur))
      && finiteVulkanSceneValue(float32(shadow.Spread))
      && shadow.Blur >= 0.0

  private func PaintBoxShadows(
    node Node, bounds ConservativeBounds, opacity float32, transformIndex int32, insetOnly bool) {
      let count = boxShadowCount(node.BoxShadows)
      if count == 0 { return }
      let supportedOwner = ShadowContextSupported(node)
      var index = count - 1
      while index >= 0 {
        let shadow = boxShadowAt(node.BoxShadows, index)
        if shadow.Inset != insetOnly {
          index--
          continue
        }
        let shadowBounds = insetOnly ? PaddingEdgeBounds(node, bounds) : bounds
        if !supportedOwner || !ValidShadowGeometry(shadow) {
          RecordUnsupportedDetail(node, VulkanSceneUnsupportedField.BoxShadows,
            VulkanSceneUnsupportedPrimitive.BoxShadow)
        } else if shadow.Color.A > uint8(0) && !shadowBounds.IsEmpty {
          let (rTL, rTR, rBR, rBL) = insetOnly
            ? (PaddingEdgeRadius(node, node.BorderTopLeftRadius, node.BorderRadius, bounds, shadowBounds, true, true),
               PaddingEdgeRadius(node, node.BorderTopRightRadius, node.BorderRadius, bounds, shadowBounds, false, true),
               PaddingEdgeRadius(node, node.BorderBottomRightRadius, node.BorderRadius, bounds, shadowBounds, false, false),
               PaddingEdgeRadius(node, node.BorderBottomLeftRadius, node.BorderRadius, bounds, shadowBounds, true, false))
            : ResolveCornerRadii(node, bounds)
          frame.AddShadow(ShadowRecord{
            Bounds: shadowBounds,
            RadiusTopLeft: rTL, RadiusTopRight: rTR, RadiusBottomRight: rBR, RadiusBottomLeft: rBL,
            OffsetX: float32(shadow.OffsetX), OffsetY: float32(shadow.OffsetY),
            Spread: float32(shadow.Spread), Blur: float32(shadow.Blur),
            Color: EffectiveColor(shadow.Color, opacity),
            MaskIndex: -1, Inset: insetOnly, TransformIndex: transformIndex,
          })
        }
        index--
      }
    }

  private func PaintShapeBoxShadows(
    node Node, bounds ConservativeBounds, opacity float32, transformIndex int32,
    geometry ResolvedShapeGeometry, outline VectorPath, insetOnly bool) {
      let count = boxShadowCount(node.BoxShadows)
      if count == 0 || bounds.IsEmpty || opacity <= 0.0F || node.ShapePath.CommandCount == 0 { return }
      var first = count - 1
      while first >= 0 && boxShadowAt(node.BoxShadows, first).Inset != insetOnly { first-- }
      if first < 0 { return }
      let mapping = geometry.Mapping
      let shapePath = geometry.Path
      if !mapping.Valid || mapping.ScaleX == 0.0F || mapping.ScaleY == 0.0F || shapePath.CommandCount == 0 { return }
      let fillColor = node.EffectiveShapeFillColor()
      let fillVisible = (fillColor.A > uint8(0) || node.ShapeFillGradient != nil || node.HasBackgroundImageState)
        && PathGeometry.For(shapePath).HasFillContour
      let shadowBase = ShapePaintedBounds(bounds, geometry)
      let strokeVisible = geometry.StrokeVisible
      let needsStrokeBands = strokeVisible && node.ShapeVectorEffect == VectorEffect.NonScalingStroke
      let fillEncoding = fillVisible ? PathBandEncoder.EnsureEncoded(shapePath, forStroke: needsStrokeBands) : nil
      var strokeEncoding PathBandEncoding? = nil
      if strokeVisible {
        let strokeSource = node.ShapeVectorEffect == VectorEffect.NonScalingStroke ? shapePath : outline
        if strokeSource.CommandCount != 0 {
          strokeEncoding = PathBandEncoder.EnsureEncoded(strokeSource, forStroke: needsStrokeBands)
        }
      }
      var index = first
      while index >= 0 {
        let shadow = boxShadowAt(node.BoxShadows, index)
        if shadow.Inset != insetOnly {
          index--
          continue
        }
        if !ValidShadowGeometry(shadow) {
          RecordUnsupportedDetail(node, VulkanSceneUnsupportedField.BoxShadows,
            VulkanSceneUnsupportedPrimitive.BoxShadow)
          index--
          continue
        }
        let maskBounds = ShapeShadowMaskBounds(shadowBase, shadow)
        if shadow.Color.A > uint8(0) && !maskBounds.IsEmpty {
          if let encoding = fillEncoding {
            let maskIndex = AddShapeShadowMask(node, shapePath, mapping, encoding, node.ShapeFillRule,
              maskBounds, transformIndex, index, false, insetOnly, shadow)
            AddShapeShadow(node, shadowBase, opacity, transformIndex, shadow, maskIndex, insetOnly)
          }
          if let encoding = strokeEncoding {
            let maskIndex = AddShapeShadowMask(node, shapePath, mapping, encoding, FillRule.NonZero,
              maskBounds, transformIndex, index, true, insetOnly, shadow)
            AddShapeShadow(node, shadowBase, opacity, transformIndex, shadow, maskIndex, insetOnly)
          }
        }
        index--
      }
    }

  private func ShapePaintedBounds(bounds ConservativeBounds, shape ResolvedShapeGeometry) ConservativeBounds {
    if !shape.Mapping.Valid || shape.Path.CommandCount == 0 { return bounds }
    let path = PathGeometry.For(shape.Path)
    let source = ConservativeBounds{
      X: path.MinX, Y: path.MinY, Width: path.MaxX - path.MinX, Height: path.MaxY - path.MinY,
    }
    return unionVulkanSceneBounds(bounds, MappedPathBounds(source, shape.Mapping).Inflate(shape.StrokeExtent + 1.0F))
  }

  private func ShapeShadowMaskBounds(bounds ConservativeBounds, shadow BoxShadow) ConservativeBounds {
    let blur = float32(shadow.Blur)
    let blurExtent = blur > 0.0F ? blur * 2.0F + 2.0F : 1.0F
    return bounds.Inflate(blurExtent + MathF.Abs(float32(shadow.Spread)))
  }

  private func AddShapeShadowMask(
    node Node, shapePath VectorPath, mapping PathMapping, encoding PathBandEncoding,
    fillRule FillRule, maskBounds ConservativeBounds, transformIndex int32,
    shadowIndex int32, stroke bool, inset bool, shadow BoxShadow) int32 {
      var contentKey = ClipContentKey(node, shapePath, node.ShapeFit, uint32(fillRule), maskBounds, transformIndex)
      contentKey = MixPathHash(contentKey, encoding.EncodingId)
      contentKey = MixPathHash(contentKey, encoding.GeometryRevision)
      contentKey = MixPathHash(contentKey, uint64(shadowIndex + 1))
      contentKey = MixPathHash(contentKey, stroke ? 3uL : 5uL)
      contentKey = MixPathHash(contentKey, inset ? 7uL : 11uL)
      contentKey = HashPathFloat(contentKey, float32(shadow.OffsetX))
      contentKey = HashPathFloat(contentKey, float32(shadow.OffsetY))
      contentKey = HashPathFloat(contentKey, float32(shadow.Spread))
      contentKey = HashPathFloat(contentKey, float32(shadow.Blur))
      let baseWord = frame.GetOrAddPath(encoding)
      let mask = frame.AddClipMask(ClipMaskRecord{
        Encoding: encoding,
        GeometryRevision: encoding.GeometryRevision,
        AtlasWordOffset: baseWord,
        AtlasWordCount: uint32(encoding.WordCount),
        CurveCount: uint32(encoding.CurveCount),
        Stroke: stroke ? ShapeGeometry.StrokeStyle(node) : PathStrokeStyle{},
        Bounds: maskBounds, PathBounds: maskBounds, Fit: ContentFit.Fill, FillRule: uint32(fillRule),
        ScaleX: mapping.ScaleX, ScaleY: mapping.ScaleY,
        TranslateX: mapping.TranslateX, TranslateY: mapping.TranslateY,
        TransformIndex: transformIndex, ContentKey: contentKey,
      })
      clipMaskCount = frame.ClipMaskCount
      return mask
    }

  private func AddShapeShadow(
    node Node, bounds ConservativeBounds, opacity float32, transformIndex int32,
    shadow BoxShadow, maskIndex int32, inset bool) {
      if maskIndex < 0 { return }
      frame.AddShadow(ShadowRecord{
        Bounds: bounds,
        OffsetX: float32(shadow.OffsetX), OffsetY: float32(shadow.OffsetY),
        Spread: float32(shadow.Spread), Blur: float32(shadow.Blur),
        Color: EffectiveColor(shadow.Color, opacity),
        MaskIndex: maskIndex, Inset: inset, TransformIndex: transformIndex,
      })
    }

  private func PaddingEdgeBounds(node Node, bounds ConservativeBounds) ConservativeBounds {
    let left = BoxGeometry.BorderWidth(node, PhysicalEdge.Left)
    let top = BoxGeometry.BorderWidth(node, PhysicalEdge.Top)
    let width = bounds.Width - left - BoxGeometry.BorderWidth(node, PhysicalEdge.Right)
    let height = bounds.Height - top - BoxGeometry.BorderWidth(node, PhysicalEdge.Bottom)
    if width <= 0.0F || height <= 0.0F { return ConservativeBounds{} }
    return ConservativeBounds{ X: bounds.X + left, Y: bounds.Y + top, Width: width, Height: height }
  }

  private func ScrollbarViewportBounds(node Node, paddingBounds ConservativeBounds) ConservativeBounds {
    let vertical = verticalScrollbarGutter(node)
    let horizontal = horizontalScrollbarGutter(node)
    if vertical <= 0.0F && horizontal <= 0.0F { return ConservativeBounds{} }
    let leftPadding = BoxGeometry.ContentLeft(node) - BoxGeometry.PaddingEdgeLeft(node)
    let topPadding = BoxGeometry.ContentTop(node) - BoxGeometry.PaddingEdgeTop(node)
    let width = vertical > 0.0F ? leftPadding + scrollViewportWidth(node) : paddingBounds.Width
    let height = horizontal > 0.0F ? topPadding + scrollViewportHeight(node) : paddingBounds.Height
    return ConservativeBounds{
      X: paddingBounds.X, Y: paddingBounds.Y,
      Width: MathF.Max(0.0F, width), Height: MathF.Max(0.0F, height),
    }
  }

  private func PaddingEdgeRadius(
    node Node, value Length, fallback Length, bounds ConservativeBounds,
    insetBounds ConservativeBounds, left bool, top bool) float32 {
      let radius = Radius(value, fallback, bounds)
      let xInset = BoxGeometry.BorderWidth(node, left ? PhysicalEdge.Left : PhysicalEdge.Right)
      let yInset = BoxGeometry.BorderWidth(node, top ? PhysicalEdge.Top : PhysicalEdge.Bottom)
      return Math.Clamp(radius - MathF.Max(xInset, yInset), 0.0F, MinDimension(insetBounds) * 0.5F)
    }

  private func ClipOutlineCorner(
    ancestor Node, ancestorCorner Length, ancestorBounds ConservativeBounds, clip ConservativeBounds,
    left bool, top bool, dx float32, dy float32,
    nodeCorner Length, nodeFallback Length, bounds ConservativeBounds, outset float32) float32 ->
      ClipCornerRadius(
        PaddingEdgeRadius(ancestor, ancestorCorner, ancestor.BorderRadius, ancestorBounds, clip, left, top),
        dx, dy, OutlineRadius(nodeCorner, nodeFallback, bounds, outset))

  private func PaintOutline(
    node Node, bounds ConservativeBounds, opacity float32, transformIndex int32, inset bool = false) {
      var ring = inset ? bounds : OutlineBounds(node, bounds)
      if ring.IsEmpty || opacity <= 0.0F { return }
      var clipTopLeft = 0.0F
      var clipTopRight = 0.0F
      var clipBottomRight = 0.0F
      var clipBottomLeft = 0.0F
      var fitX = true
      var fitY = true
      var current = node
      while (fitX || fitY) && !current.IsPortal && !current.HasVisualTransform {
        guard let ancestor = current.Parent else { break }
        current = ancestor
        fitX = fitX && maxScrollX(ancestor) <= 0.0F && ancestor.ScrollX == 0.0F
        fitY = fitY && maxScrollY(ancestor) <= 0.0F && ancestor.ScrollY == 0.0F
        let clipsX = fitX && ancestor.OverflowX != Overflow.Visible
        let clipsY = fitY && ancestor.OverflowY != Overflow.Visible
        let ancestorBounds = NodeBounds(ancestor)
        let clip = PaddingEdgeBounds(ancestor, ancestorBounds)
        if (!clipsX && !clipsY) || clip.IsEmpty { continue }
        let overshoot = MathF.Max(
          clipsX ? MathF.Max(clip.X - ring.X, ring.Right - clip.Right) : 0.0F,
          clipsY ? MathF.Max(clip.Y - ring.Y, ring.Bottom - clip.Bottom) : 0.0F)
        let outset = MathF.Min(MathF.Min(bounds.X - ring.X, bounds.Y - ring.Y),
          MathF.Min(ring.Right - bounds.Right, ring.Bottom - bounds.Bottom))
        if overshoot > 0.0F && outset > 0.0F {
          PaintOutline(node, bounds, opacity, transformIndex, true)
          return
        }
        let left = clipsX ? MathF.Max(ring.X, clip.X) : ring.X
        let top = clipsY ? MathF.Max(ring.Y, clip.Y) : ring.Y
        let right = clipsX ? MathF.Min(ring.Right, clip.Right) : ring.Right
        let bottom = clipsY ? MathF.Min(ring.Bottom, clip.Bottom) : ring.Bottom
        if right <= left || bottom <= top { return }
        ring = ConservativeBounds{ X: left, Y: top, Width: right - left, Height: bottom - top }
        if clipsX && clipsY {
          clipTopLeft = MathF.Max(clipTopLeft, ClipOutlineCorner(ancestor, ancestor.BorderTopLeftRadius,
            ancestorBounds, clip, true, true, left - clip.X, top - clip.Y,
            node.BorderTopLeftRadius, node.BorderRadius, bounds, MathF.Min(bounds.X - left, bounds.Y - top)))
          clipTopRight = MathF.Max(clipTopRight, ClipOutlineCorner(ancestor, ancestor.BorderTopRightRadius,
            ancestorBounds, clip, false, true, clip.Right - right, top - clip.Y,
            node.BorderTopRightRadius, node.BorderRadius, bounds, MathF.Min(right - bounds.Right, bounds.Y - top)))
          clipBottomRight = MathF.Max(clipBottomRight, ClipOutlineCorner(ancestor, ancestor.BorderBottomRightRadius,
            ancestorBounds, clip, false, false, clip.Right - right, clip.Bottom - bottom,
            node.BorderBottomRightRadius, node.BorderRadius, bounds, MathF.Min(right - bounds.Right, bottom - bounds.Bottom)))
          clipBottomLeft = MathF.Max(clipBottomLeft, ClipOutlineCorner(ancestor, ancestor.BorderBottomLeftRadius,
            ancestorBounds, clip, true, false, left - clip.X, clip.Bottom - bottom,
            node.BorderBottomLeftRadius, node.BorderRadius, bounds, MathF.Min(bounds.X - left, bottom - bounds.Bottom)))
        }
      }
      if !inset && (clipTopLeft > 0.0F || clipTopRight > 0.0F || clipBottomRight > 0.0F || clipBottomLeft > 0.0F)
        && (ring.X < bounds.X || ring.Y < bounds.Y || ring.Right > bounds.Right || ring.Bottom > bounds.Bottom) {
          PaintOutline(node, bounds, opacity, transformIndex, true)
          return
        }
      let width = OutlineWidth(node)
      let color = EffectiveColor(node.OutlineColor, opacity)
      frame.AddPerEdgeBorder(PerEdgeBorderRecord{
        Bounds: ring,
        TopWidth: width, RightWidth: width, BottomWidth: width, LeftWidth: width,
        RadiusTopLeft: MathF.Max(clipTopLeft, OutlineRadius(node.BorderTopLeftRadius,
          node.BorderRadius, bounds, MathF.Min(bounds.X - ring.X, bounds.Y - ring.Y))),
        RadiusTopRight: MathF.Max(clipTopRight, OutlineRadius(node.BorderTopRightRadius,
          node.BorderRadius, bounds, MathF.Min(ring.Right - bounds.Right, bounds.Y - ring.Y))),
        RadiusBottomRight: MathF.Max(clipBottomRight, OutlineRadius(node.BorderBottomRightRadius,
          node.BorderRadius, bounds, MathF.Min(ring.Right - bounds.Right, ring.Bottom - bounds.Bottom))),
        RadiusBottomLeft: MathF.Max(clipBottomLeft, OutlineRadius(node.BorderBottomLeftRadius,
          node.BorderRadius, bounds, MathF.Min(bounds.X - ring.X, ring.Bottom - bounds.Bottom))),
        TopColor: color, RightColor: color, BottomColor: color, LeftColor: color,
        Style: uint32(int32(BorderStyle.Solid)), TransformIndex: transformIndex,
      })
    }

  private func ClipCornerRadius(radius float32, x float32, y float32, own float32) float32 {
    let remaining = radius - own
    let centerX = remaining - x
    let centerY = remaining - y
    return centerX > 0.0F && centerY > 0.0F
      && centerX * centerX + centerY * centerY > remaining * remaining
      ? radius - MathF.Min(x, y) : 0.0F
  }

  private func OutlineBounds(node Node, bounds ConservativeBounds) ConservativeBounds {
    if node.Kind == NodeKind.Shape || !node.HasOutlineState || bounds.IsEmpty || node.OutlineColor.A <= 0.0F {
      return ConservativeBounds{}
    }
    let width = OutlineWidth(node)
    let offset = OutlineOffset(node)
    if !finiteVulkanSceneValue(width) || !finiteVulkanSceneValue(offset) || width <= 0.0F {
      return ConservativeBounds{}
    }
    let amount = offset + width
    if !finiteVulkanSceneValue(amount) { return ConservativeBounds{} }
    let result = bounds.Inflate(amount)
    if !finiteVulkanSceneValue(result.X) || !finiteVulkanSceneValue(result.Y)
      || !finiteVulkanSceneValue(result.Width) || !finiteVulkanSceneValue(result.Height) || result.IsEmpty {
        return ConservativeBounds{}
      }
    return result
  }

  private func OutlineWidth(node Node) float32 {
    let width = node.OutlineWidth.PxValue
    if !finiteVulkanSceneValue(width) || width <= 0.0F { return width }
    let density = TransformGeometry.PixelDensity(node)
    return MathF.Max(1.0F, MathF.Round(width * density, MidpointRounding.AwayFromZero)) / density
  }

  private func OutlineOffset(node Node) float32 {
    let offset = node.OutlineOffset.PxValue
    if !finiteVulkanSceneValue(offset) || offset == 0.0F { return offset }
    let density = TransformGeometry.PixelDensity(node)
    return MathF.Round(offset * density, MidpointRounding.AwayFromZero) / density
  }

  private func OutlineRadius(value Length, fallback Length, bounds ConservativeBounds, amount float32) float32 {
    let resolved = Radius(value, fallback, bounds)
    let radius = resolved > 0.0F ? resolved + amount : 0.0F
    return radius > 0.0F && finiteVulkanSceneValue(radius) ? radius : 0.0F
  }

  private func ExpandedChunkBounds(node Node, bounds ConservativeBounds, eligible bool) ConservativeBounds {
    if bounds.IsEmpty { return bounds }
    let count = boxShadowCount(node.BoxShadows)
    var result = if node.Kind != NodeKind.Shape && HasRadius(node, bounds)
      && (node.BackgroundColor.A > 0.0F || node.BackgroundGradient != nil || HasBorderWidth(node, bounds)) {
        bounds.Inflate(1.0F)
      } else { bounds }
    if node.Kind == NodeKind.Shape {
      let shape = ShapeGeometry.Resolve(node, Rect{ X: bounds.X, Y: bounds.Y, W: bounds.Width, H: bounds.Height })
      result = ShapePaintedBounds(result, shape)
    } else if node.SvgAlphabeticBaseline {
      let ascent = node.FontSize.Unit == LengthUnit.Px && finiteVulkanSceneValue(node.FontSize.Value)
        ? MathF.Max(0.0F, node.FontSize.Value) * 1.25F : 20.0F
      result = unionVulkanSceneBounds(result, ConservativeBounds{
        X: bounds.X, Y: bounds.Y - ascent, Width: bounds.Width, Height: bounds.Height + ascent,
      })
    }
    let outlineBounds = OutlineBounds(node, bounds)
    if !outlineBounds.IsEmpty { result = unionVulkanSceneBounds(result, outlineBounds) }
    if eligible {
      let shadowSource = node.Kind == NodeKind.Shape ? result : bounds
      for index in 0 ... count {
        let shadow = boxShadowAt(node.BoxShadows, index)
        if !shadow.Inset && shadow.Color.A > uint8(0) && ValidShadowGeometry(shadow) {
          let spread = MathF.Max(float32(shadow.Spread), 0.0F)
          let blur = float32(shadow.Blur)
          let extent = (blur > 0.0F ? blur * 2.0F + 2.0F : 0.0F) + spread
          result = unionVulkanSceneBounds(result, ConservativeBounds{
            X: shadowSource.X + float32(shadow.OffsetX) - extent,
            Y: shadowSource.Y + float32(shadow.OffsetY) - extent,
            Width: shadowSource.Width + extent + extent,
            Height: shadowSource.Height + extent + extent,
          })
        }
      }
    }
    if node.Kind == NodeKind.Text || node.Kind == NodeKind.Entry || node.Kind == NodeKind.Editor {
      let pad = TextEffectChunkPad(node)
      if pad > 0.0F { result = result.Inflate(pad) }
    }
    return result
  }

  private func TextEffectChunkPad(node Node) float32 {
    var result = textPaintPad(node.TextStrokeWidth.PxValue, node.TextShadows)
    if node.Kind == NodeKind.Entry { return result }
    if node.Kind == NodeKind.Text && PassiveTextPresentations.Read(node) == nil { return result }
    if node.Kind == NodeKind.Editor {
      let layout = TextEditorLayouts.For(node, BoxGeometry.ContentWidth(node), BoxGeometry.ContentHeight(node))
      for lineIndex in 0 ... layout.Lines.Count {
        let line = layout.Lines[lineIndex]
        if let baseStyle = line.Paragraph.BaseStyle {
          result = MathF.Max(result, textPaintPad(baseStyle.StrokeWidth, baseStyle.Shadows))
        }
        for runIndex in 0 ... line.Runs.Count {
          let run = line.Runs[runIndex]
          result = MathF.Max(result, textPaintPad(run.Style.StrokeWidth, run.Style.Shadows))
        }
      }
      return result
    }
    if let rich = TextLayouts.For(node, BoxGeometry.ContentWidth(node)).Rich {
      for line in rich.Lines { result = MathF.Max(result, line.PaintPad) }
    }
    return result
  }

  private func ShadowContextSupported(node Node) bool ->
    node.Kind == NodeKind.Container || node.Kind == NodeKind.Button
      || node.Kind == NodeKind.Text || node.Kind == NodeKind.Entry
      || node.Kind == NodeKind.Editor || node.Kind == NodeKind.Shape
      || node.Kind == NodeKind.Image

  private func ResolveCornerRadii(node Node, bounds ConservativeBounds) (float32, float32, float32, float32) -> (
    Radius(node.BorderTopLeftRadius, node.BorderRadius, bounds),
    Radius(node.BorderTopRightRadius, node.BorderRadius, bounds),
    Radius(node.BorderBottomRightRadius, node.BorderRadius, bounds),
    Radius(node.BorderBottomLeftRadius, node.BorderRadius, bounds)
  )

  private func PaintSolid(
    color Color, node Node, bounds ConservativeBounds, opacity float32,
    transformIndex int32, clipOwnsOuterCoverage bool = false) {
      if color.A <= 0.0F || opacity <= 0.0F || bounds.IsEmpty { return }
      if HasRadius(node, bounds) && !clipOwnsOuterCoverage {
        let (rTL, rTR, rBR, rBL) = ResolveCornerRadii(node, bounds)
        let opaqueBorderWidth = OpaqueRoundedBorderCompensationWidth(node, bounds, opacity)
        frame.AddRoundedBox(RoundedBoxRecord{
          Bounds: bounds,
          RadiusTopLeft: rTL, RadiusTopRight: rTR, RadiusBottomRight: rBR, RadiusBottomLeft: rBL,
          OpaqueBorderWidth: opaqueBorderWidth, OpaqueBorderHeight: opaqueBorderWidth,
          Color: color.ToPackedRgba(), Opacity: opacity, TransformIndex: transformIndex,
        })
      } else {
        frame.AddSolidBox(SolidBoxRecord{
          Bounds: bounds, Color: color.ToPackedRgba(), Opacity: opacity, TransformIndex: transformIndex,
        })
      }
    }

  private func OpaqueRoundedBorderCompensationWidth(node Node, bounds ConservativeBounds, opacity float32) float32 {
    if (node.Kind != NodeKind.Container && node.Kind != NodeKind.Button)
      || bounds.IsEmpty || opacity != 1.0F || node.Opacity != 1.0
      || node.BackgroundColor.A != uint8(255) || node.BackgroundGradient != nil
      || node.HasBackgroundImageState || boxShadowCount(node.BoxShadows) != 0
      || node.BorderStyle != BorderStyle.Solid {
        return 0.0F
      }
    let basis = MinDimension(bounds)
    let top = ResolveLength(node.BorderTopWidth, basis)
    if top <= 0.0F || ResolveLength(node.BorderRightWidth, basis) != top
      || ResolveLength(node.BorderBottomWidth, basis) != top
      || ResolveLength(node.BorderLeftWidth, basis) != top {
        return 0.0F
      }
    let (rTL, rTR, rBR, rBL) = ResolveCornerRadii(node, bounds)
    if rTL < top || rTR != rTL || rBR != rTL || rBL != rTL { return 0.0F }
    let color = node.BorderTopColor.ToPackedRgba()
    if node.BorderTopColor.A != uint8(255) || node.BorderRightColor.A != uint8(255)
      || node.BorderBottomColor.A != uint8(255) || node.BorderLeftColor.A != uint8(255)
      || node.BorderRightColor.ToPackedRgba() != color
      || node.BorderBottomColor.ToPackedRgba() != color
      || node.BorderLeftColor.ToPackedRgba() != color {
        return 0.0F
      }
    return top
  }

  private func PaintBorder(
    node Node, bounds ConservativeBounds, opacity float32,
    transformIndex int32, clipOwnsOuterCoverage bool = false) {
      let basis = MinDimension(bounds)
      let top = ResolveLength(node.BorderTopWidth, basis)
      let right = ResolveLength(node.BorderRightWidth, basis)
      let bottom = ResolveLength(node.BorderBottomWidth, basis)
      let left = ResolveLength(node.BorderLeftWidth, basis)
      if top <= 0.0F && right <= 0.0F && bottom <= 0.0F && left <= 0.0F { return }
      if node.BorderStyle != BorderStyle.Solid && node.BorderStyle != BorderStyle.Dashed
        && node.BorderStyle != BorderStyle.Dotted {
          MarkUnsupported(VulkanSceneUnsupportedKind.BorderStyle)
          return
        }
      let (rTL, rTR, rBR, rBL) = ResolveCornerRadii(node, bounds)
      frame.AddPerEdgeBorder(PerEdgeBorderRecord{
        Bounds: bounds, TopWidth: top, RightWidth: right, BottomWidth: bottom, LeftWidth: left,
        RadiusTopLeft: rTL, RadiusTopRight: rTR, RadiusBottomRight: rBR, RadiusBottomLeft: rBL,
        TopColor: EffectiveColor(node.BorderTopColor, opacity),
        RightColor: EffectiveColor(node.BorderRightColor, opacity),
        BottomColor: EffectiveColor(node.BorderBottomColor, opacity),
        LeftColor: EffectiveColor(node.BorderLeftColor, opacity),
        Style: uint32(int32(node.BorderStyle)),
        ClipOwnsOuterCoverage: clipOwnsOuterCoverage,
        TransformIndex: transformIndex,
      })
    }

  private func PaintGradient(
    node Node, gradient Gradient, bounds ConservativeBounds, opacity float32,
    transformIndex int32, clipOwnsOuterCoverage bool = false,
    paintBounds ConservativeBounds = default(ConservativeBounds),
    currentColorOverride Color? = nil) {
      if bounds.IsEmpty { return }
      let (isRadial, primitive) = switch gradient {
        case _ is VectorLinearGradient, _ is LinearGradient: (false, VulkanSceneUnsupportedPrimitive.LinearGradient)
        case _ is VectorRadialGradient, _ is RadialGradient: (true, VulkanSceneUnsupportedPrimitive.RadialGradient)
        case _: (false, VulkanSceneUnsupportedPrimitive.Gradient)
      }
      let stops = gradient.Stops
      if primitive == VulkanSceneUnsupportedPrimitive.Gradient || stops.Count < 2 {
        MarkUnsupported(node, VulkanSceneUnsupportedKind.Gradient,
          VulkanSceneUnsupportedField.BackgroundGradient, primitive)
        return
      }
      let start = frame.GradientStopCount
      let currentColorStops = (gradient as VectorGradientBase)?.CurrentColorStops
      let activeCurrentColor = currentColorOverride ?? node.Color
      for index in 0 ... stops.Count {
        let stop = stops[index]
        let stopColor = if currentColorStops != nil && currentColorStops[index] {
          Color.FromNormalized(activeCurrentColor.R01, activeCurrentColor.G01, activeCurrentColor.B01, activeCurrentColor.A01 * stop.Color.A01)
        } else {
          stop.Color
        }
        frame.AddGradientStop(GradientStopRecord{ Offset: float32(stop.Offset), Color: stopColor.ToPackedRgba() })
      }
      let coverage = paintBounds.IsEmpty ? bounds : paintBounds
      let (rTL, rTR, rBR, rBL) = clipOwnsOuterCoverage ? (0.0F, 0.0F, 0.0F, 0.0F) : ResolveCornerRadii(node, bounds)
      if !isRadial {
        var startX float32
        var startY float32
        var endX float32
        var endY float32
        if let compiled = gradient as VectorLinearGradient? {
          startX = bounds.X + bounds.Width * float32(compiled.X0)
          startY = bounds.Y + bounds.Height * float32(compiled.Y0)
          endX = bounds.X + bounds.Width * float32(compiled.X1)
          endY = bounds.Y + bounds.Height * float32(compiled.Y1)
        } else {
          let linear = cast[LinearGradient](gradient)
          let radians = float32(linear.Angle % 360.0) * MathF.PI / 180.0F
          let dx = MathF.Sin(radians)
          let dy = -MathF.Cos(radians)
          let half = 0.5F * (MathF.Abs(dx) * bounds.Width + MathF.Abs(dy) * bounds.Height)
          let centerX = bounds.X + bounds.Width * 0.5F
          let centerY = bounds.Y + bounds.Height * 0.5F
          startX = centerX - dx * half
          startY = centerY - dy * half
          endX = centerX + dx * half
          endY = centerY + dy * half
        }
        frame.AddLinearGradient(LinearGradientRecord{
          Bounds: coverage,
          RadiusTopLeft: rTL, RadiusTopRight: rTR, RadiusBottomRight: rBR, RadiusBottomLeft: rBL,
          StartX: startX, StartY: startY, EndX: endX, EndY: endY,
          StopStart: start, StopCount: stops.Count, Opacity: opacity, TransformIndex: transformIndex,
        })
      } else {
        var centerX float32
        var centerY float32
        var radiusX float32
        var radiusY float32
        if let compiled = gradient as VectorRadialGradient? {
          centerX = bounds.X + bounds.Width * float32(compiled.CenterX)
          centerY = bounds.Y + bounds.Height * float32(compiled.CenterY)
          radiusX = bounds.Width * float32(compiled.RadiusX)
          radiusY = bounds.Height * float32(compiled.RadiusY)
        } else {
          let radial = cast[RadialGradient](gradient)
          centerX = bounds.X + bounds.Width * float32(radial.CenterX)
          centerY = bounds.Y + bounds.Height * float32(radial.CenterY)
          radiusX = bounds.Width * float32(radial.Radius)
          radiusY = bounds.Height * float32(radial.Radius)
        }
        frame.AddRadialGradient(RadialGradientRecord{
          Bounds: coverage,
          RadiusTopLeft: rTL, RadiusTopRight: rTR, RadiusBottomRight: rBR, RadiusBottomLeft: rBL,
          CenterX: centerX, CenterY: centerY, RadiusX: radiusX, RadiusY: radiusY,
          StopStart: start, StopCount: stops.Count, Opacity: opacity, TransformIndex: transformIndex,
        })
      }
    }

  private func HasRadius(node Node, bounds ConservativeBounds) bool {
    let (rTL, rTR, rBR, rBL) = ResolveCornerRadii(node, bounds)
    return rTL > 0.0F || rTR > 0.0F || rBR > 0.0F || rBL > 0.0F
  }

  private func Radius(value Length, fallback Length, bounds ConservativeBounds) float32 ->
    BoxGeometry.Radius(value, fallback, bounds.Width, bounds.Height)

  private func ResolveLength(value Length, basis float32) float32 {
    if !value.HasMagnitude || !finiteVulkanSceneValue(value.Value) { return 0.0F }
    let resolved = value.Unit == LengthUnit.Percent ? basis * value.Value / 100.0F : value.Value
    return !finiteVulkanSceneValue(resolved) || resolved <= 0.0F ? 0.0F : resolved
  }

  private func MinDimension(bounds ConservativeBounds) float32 -> MathF.Min(bounds.Width, bounds.Height)

  private func EffectiveColor(color Color, opacity float32) uint32 ->
    Color.FromNormalized(color.R01, color.G01, color.B01, color.A01 * opacity).ToPackedRgba()
}
