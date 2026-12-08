package Goo

import System
import System.Collections.Generic
import System.Collections.ObjectModel

internal enum VectorTextAnchor { Start; Middle; End }
internal enum VectorTextBaseline { Alphabetic; Central; Hanging }

internal sealed class VectorTextSpan {
  internal let Content string
  internal let FontFamily string?
  internal let FontSize float64
  internal let FontWeight float64
  internal let FontStyle FontStyle
  internal let LetterSpacing float64
  internal let Decoration TextDecoration
  internal let Fill Paint?
  internal let StrokeWidth float64
  internal let StrokeColor Color

  internal init(
    content string, fontFamily string?, fontSize float64, fontWeight float64,
    fontStyle FontStyle, letterSpacing float64, decoration TextDecoration,
    fill Paint?, strokeWidth float64, strokeColor Color
  ) {
    Content = content
    FontFamily = fontFamily
    FontSize = fontSize
    FontWeight = fontWeight
    FontStyle = fontStyle
    LetterSpacing = letterSpacing
    Decoration = decoration
    Fill = fill
    StrokeWidth = strokeWidth
    StrokeColor = strokeColor
  }
}

internal sealed class VectorText {
  internal let X float64
  internal let Y float64
  internal let Anchor VectorTextAnchor
  internal let Baseline VectorTextBaseline
  internal let FontFamily string?
  internal let FontSize float64
  internal let FontWeight float64
  internal let FontStyle FontStyle
  internal let LetterSpacing float64
  internal let Decoration TextDecoration
  internal let Fill Paint?
  internal let StrokeWidth float64
  internal let StrokeColor Color
  internal let Content string
  internal let Spans ([]VectorTextSpan)?

  internal init(
    x float64, y float64, anchor VectorTextAnchor, baseline VectorTextBaseline,
    fontFamily string?, fontSize float64, fontWeight float64, fontStyle FontStyle,
    letterSpacing float64, decoration TextDecoration, fill Paint?,
    strokeWidth float64, strokeColor Color, content string, spans ([]VectorTextSpan)?
  ) {
    X = x
    Y = y
    Anchor = anchor
    Baseline = baseline
    FontFamily = fontFamily
    FontSize = fontSize
    FontWeight = fontWeight
    FontStyle = fontStyle
    LetterSpacing = letterSpacing
    Decoration = decoration
    Fill = fill
    StrokeWidth = strokeWidth
    StrokeColor = strokeColor
    Content = content
    Spans = spans
  }
}

internal struct VectorNodeStyle {
  private var key string?
  private var fill Paint?
  private var stroke Stroke?
  private var transform Transform
  private var opacityOffset float64
  private var clipPath VectorPath = VectorPath.Empty
  private var fillRule FillRule = FillRule.NonZero
  private var clipFillRule FillRule = FillRule.NonZero

  internal prop Key string? { get -> key; init -> key = value }
  internal prop Fill Paint? { get -> fill; init -> fill = value }
  internal prop Stroke Stroke? { get -> stroke; init -> stroke = value }
  internal prop Transform Transform { get -> transform; init -> transform = value }
  internal prop Opacity float64 {
    get -> 1.0 + opacityOffset
    init {
      if !finiteVectorValue(value) || value < 0.0 || value > 1.0 {
        throw ArgumentOutOfRangeException("opacity")
      }
      opacityOffset = value - 1.0
    }
  }
  internal prop ClipPath VectorPath {
    get -> clipPath
    init -> clipPath = value
  }
  internal prop FillRule FillRule {
    get -> fillRule
    init {
      if !Enum.IsDefined(value) { throw ArgumentOutOfRangeException("FillRule") }
      fillRule = value
    }
  }
  internal prop ClipPathFillRule FillRule {
    get -> clipFillRule
    init {
      if !Enum.IsDefined(value) { throw ArgumentOutOfRangeException("ClipPathFillRule") }
      clipFillRule = value
    }
  }

  internal init() { }
}

internal class VectorNode {
  private let key string?
  private let path VectorPath
  private let fill Paint?
  private let stroke Stroke?
  private let transform Transform
  private let opacity float64
  private let clipPath VectorPath
  private let fillRule FillRule
  private let clipFillRule FillRule
  private let children IReadOnlyList[VectorNode]
  internal let LocalColor Color?
  internal let Text VectorText?

  internal prop Path VectorPath { get -> path }
  internal prop Key string? { get -> key }
  internal prop Fill Paint? { get -> fill }
  internal prop Stroke Stroke? { get -> stroke }
  internal prop Transform Transform { get -> transform }
  internal prop Opacity float64 { get -> opacity }
  internal prop ClipPath VectorPath { get -> clipPath }
  internal prop FillRule FillRule { get -> fillRule }
  internal prop ClipPathFillRule FillRule { get -> clipFillRule }
  internal prop Style VectorNodeStyle { get -> VectorNodeStyle {
    Key: key,
    Fill: fill,
    Stroke: stroke,
    Transform: transform,
    Opacity: opacity,
    ClipPath: clipPath,
    FillRule: fillRule,
    ClipPathFillRule: clipFillRule,
  } }
  internal prop Children IReadOnlyList[VectorNode] { get -> children }

  internal convenience init(path VectorPath) {
    init(path, VectorNodeStyle{}, []VectorNode{})
  }

  internal convenience init(path VectorPath, style VectorNodeStyle) {
    init(path, style, []VectorNode{})
  }

  internal init(path VectorPath, style VectorNodeStyle, children []VectorNode) {
    this.key = style.Key
    this.path = path
    this.fill = style.Fill
    this.stroke = style.Stroke
    this.transform = style.Transform
    this.opacity = style.Opacity
    this.clipPath = style.ClipPath
    this.fillRule = style.FillRule
    this.clipFillRule = style.ClipPathFillRule
    this.children = copyVectorChildren(children)
    LocalColor = nil
    Text = nil
  }

  internal init(
    path VectorPath, style VectorNodeStyle, children []VectorNode,
    localColor Color?, text VectorText?, trustedChildren bool = false
  ) {
    this.key = style.Key
    this.path = path
    this.fill = style.Fill
    this.stroke = style.Stroke
    this.transform = style.Transform
    this.opacity = style.Opacity
    this.clipPath = style.ClipPath
    this.fillRule = style.FillRule
    this.clipFillRule = style.ClipPathFillRule
    this.children = trustedChildren ? Array.AsReadOnly(children) : copyVectorChildren(children)
    LocalColor = localColor
    Text = text
  }

  internal convenience init(children []VectorNode) {
    init(VectorPath.Empty, VectorNodeStyle{}, children)
  }
}

internal sealed class VectorAssetDocument {
  internal let ViewBoxX float64
  internal let ViewBoxY float64
  internal let ViewBoxWidth float64
  internal let ViewBoxHeight float64
  internal let Nodes []VectorNode
  internal let PublicNodes IReadOnlyList[VectorNode]
  internal let Parents []int32
  internal let FirstChildren []int32
  internal let ChildCounts []int32
  internal let Roots []int32
  internal let ContourCount int32
  internal let CurveCount int32
  internal let PaintCount int32
  internal let StrokeCount int32
  internal let ClipCount int32

  internal init(viewBoxX float64, viewBoxY float64, viewBoxWidth float64,
    viewBoxHeight float64, roots []VectorNode, trustedNormalized bool = false) {
      validateVectorViewBox(viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight)
      if Object.ReferenceEquals(roots, nil) {
        throw ArgumentNullException("roots")
      }
      let effectiveRoots []VectorNode = if trustedNormalized {
        roots
      } else {
        for i in 0 ... roots.Length {
          if Object.ReferenceEquals(roots[i], nil) {
            throw ArgumentException("roots cannot contain nil", "roots")
          }
        }
        let active = List[VectorNode]()
        for i in 0 ... roots.Length {
          validateVectorNodeGraph(roots[i], 0, active)
        }
        let normalized = [roots.Length]VectorNode
        for i in 0 ... roots.Length {
          normalized[i] = normalizeVectorNode(roots[i], viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight)
        }
        normalized
      }
      let nodes = List[VectorNode](effectiveRoots.Length)
      let parents = List[int32](effectiveRoots.Length)
      let firstChildren = List[int32](effectiveRoots.Length)
      let childCounts = List[int32](effectiveRoots.Length)
      let rootIndices = [effectiveRoots.Length]int32
      for i in 0 ... effectiveRoots.Length {
        rootIndices[i] = nodes.Count
        nodes.Add(effectiveRoots[i])
        parents.Add(-1)
        firstChildren.Add(-1)
        childCounts.Add(0)
      }
      var queueIndex int32 = 0
      while queueIndex < nodes.Count {
        let node = nodes[queueIndex]
        let first = nodes.Count
        let children = node.Children
        for childIndex in 0 ... children.Count {
          nodes.Add(children[childIndex])
          parents.Add(queueIndex)
          firstChildren.Add(-1)
          childCounts.Add(0)
        }
        if children.Count > 0 {
          firstChildren[queueIndex] = first
          childCounts[queueIndex] = children.Count
        }
        queueIndex++
      }
      ViewBoxX = viewBoxX
      ViewBoxY = viewBoxY
      ViewBoxWidth = viewBoxWidth
      ViewBoxHeight = viewBoxHeight
      let nodeArray = nodes.ToArray()
      Nodes = nodeArray
      PublicNodes = Array.AsReadOnly(nodeArray)
      Parents = parents.ToArray()
      FirstChildren = firstChildren.ToArray()
      ChildCounts = childCounts.ToArray()
      Roots = rootIndices
      var contours int32 = 0
      var curves int32 = 0
      var paints int32 = 0
      var strokes int32 = 0
      var clips int32 = 0
      for node in nodeArray {
        if node.Path.CommandCount != 0 {
          if let data = node.Path.payload && data.NormalizedQuadratics != nil {
            contours += data.NormalizedContourCount
            curves += data.NormalizedQuadraticCount
          } else {
            let geometry = PathGeometry.For(node.Path)
            contours += geometry.ContourCount
            curves += geometry.QuadraticCount
          }
        }
        if node.Fill != nil { paints++ }
        if let currentStroke = node.Stroke {
          paints++
          strokes++
          if currentStroke.Paint.Gradient != nil {
            throw NotSupportedException("Gradient vector strokes are not supported")
          }
        }
        if node.ClipPath.CommandCount != 0 { clips++ }
      }
      ContourCount = contours
      CurveCount = curves
      PaintCount = paints
      StrokeCount = strokes
      ClipCount = clips
    }
}

internal func normalizeVectorNode(node VectorNode, viewBoxX float64,
  viewBoxY float64, viewBoxWidth float64, viewBoxHeight float64) VectorNode {
    let sourceChildren = node.Children
    var anyChanged = false
    let children = [sourceChildren.Count]VectorNode
    for i in 0 ... sourceChildren.Count {
      let child = sourceChildren[i]
      let normalized = normalizeVectorNode(child, viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight)
      children[i] = normalized
      if !Object.ReferenceEquals(normalized, child) { anyChanged = true }
    }
    let nextPath = normalizeVectorPath(node.Path, viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight)
    let nextClip = normalizeVectorPath(node.ClipPath, viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight)
    if !anyChanged && Object.ReferenceEquals(nextPath.payload, node.Path.payload)
      && Object.ReferenceEquals(nextClip.payload, node.ClipPath.payload) {
      return node
    }
    let style = VectorNodeStyle{
      Key: node.Key,
      Fill: node.Fill,
      Stroke: node.Stroke,
      Transform: node.Transform,
      Opacity: node.Opacity,
      ClipPath: nextClip,
      FillRule: node.FillRule,
      ClipPathFillRule: node.ClipPathFillRule,
    }
    return VectorNode(nextPath, style, children, node.LocalColor, node.Text, trustedChildren: true)
  }

internal func normalizeVectorPath(path VectorPath, viewBoxX float64,
  viewBoxY float64, viewBoxWidth float64, viewBoxHeight float64) VectorPath {
    if path.CommandCount == 0 { return VectorPath.Empty }
    if let payload = path.payload {
      if let quads = payload.NormalizedQuadratics, let contours = payload.NormalizedContours {
        if payload.CurveSource == nil && payload.NormalizedOwner == nil {
          if path.ViewBoxX == 0.0 && path.ViewBoxY == 0.0
            && path.ViewBoxWidth == viewBoxWidth && path.ViewBoxHeight == viewBoxHeight {
            return path
          }
          return VectorPath.CreateNormalizedTrusted(quads, contours, 0.0, 0.0,
            viewBoxWidth, viewBoxHeight, nil, payload.HasClosedContour)
        }
      }
    }
    let geometry = PathGeometry.For(path)
    let quadratics = [geometry.QuadraticCount]PathQuadratic
    if quadratics.Length > 0 { Array.Copy(geometry.Quadratics, quadratics, quadratics.Length) }
    let contours = [geometry.ContourCount]PathContour
    if contours.Length > 0 { Array.Copy(geometry.Contours, contours, contours.Length) }
    return VectorPath.CreateNormalizedTrusted(quadratics, contours, 0.0, 0.0,
      viewBoxWidth, viewBoxHeight, path.payload?.CurveSource ?? path.payload, geometry.HasClosedContour)
  }

internal func validateVectorNodeGraph(node VectorNode, depth int32,
  active List[VectorNode]) {
    if depth >= 1024 {
      throw InvalidOperationException("Vector asset render depth exceeded")
    }
    if active.Contains(node) {
      throw ArgumentException("Vector node graph contains a cycle", "roots")
    }
    active.Add(node)
    for child in node.Children {
      if Object.ReferenceEquals(child, nil) {
        throw ArgumentException("children cannot contain nil", "children")
      }
      validateVectorNodeGraph(child, depth + 1, active)
    }
    active.RemoveAt(active.Count - 1)
  }

internal func copyVectorChildren(children []VectorNode) IReadOnlyList[VectorNode] {
  if Object.ReferenceEquals(children, nil) {
    throw ArgumentNullException("children")
  }
  let copy = [children.Length]VectorNode
  for i in 0 ... children.Length {
    let child = children[i]
    if Object.ReferenceEquals(child, nil) {
      throw ArgumentException("children cannot contain nil", "children")
    }
    copy[i] = child
  }
  return Array.AsReadOnly(copy)
}

internal func finiteVectorValue(value float64) bool -> !Double.IsNaN(value) && !Double.IsInfinity(value)
  && !Single.IsNaN(float32(value)) && !Single.IsInfinity(float32(value))

internal func validateVectorViewBox(x float64, y float64, width float64, height float64) {
  if !finiteVectorValue(x) { throw ArgumentOutOfRangeException("viewBoxX") }
  if !finiteVectorValue(y) { throw ArgumentOutOfRangeException("viewBoxY") }
  if !finiteVectorValue(width) || width <= 0.0 {
    throw ArgumentOutOfRangeException("viewBoxWidth")
  }
  if !finiteVectorValue(height) || height <= 0.0 {
    throw ArgumentOutOfRangeException("viewBoxHeight")
  }
}
