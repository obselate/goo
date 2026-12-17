package Goo

import System
import System.Collections.Generic

internal enum VectorTextAnchor { Start; Middle; End }
internal enum VectorTextBaseline { Alphabetic; Central; Hanging }

internal sealed data class VectorTextSpan(
  Content string, FontFamily string?, FontSize float64, FontWeight float64,
  FontStyle FontStyle, LetterSpacing float64, Decoration TextDecoration,
  Fill Paint?, StrokeWidth float64, StrokeColor Color
) { }

internal sealed data class VectorText(
  X float64, Y float64, Anchor VectorTextAnchor, Baseline VectorTextBaseline,
  FontFamily string?, FontSize float64, FontWeight float64, FontStyle FontStyle,
  LetterSpacing float64, Decoration TextDecoration, Fill Paint?,
  StrokeWidth float64, StrokeColor Color, Content string, Spans ([]VectorTextSpan)?
) { }

internal struct VectorNodeStyle {
  private var opacityOffset float64
  private var fillRule FillRule
  private var clipFillRule FillRule
  internal var clipPath VectorPath

  internal prop Key string? { get; init }
  internal prop Fill Paint? { get; init }
  internal prop Stroke Stroke? { get; init }
  internal prop Transform Transform { get; init }
  internal prop ClipPath VectorPath { get -> clipPath; init -> clipPath = value }
  internal prop Opacity float64 {
    get -> 1.0 + opacityOffset
    init {
      if !motionFiniteFloat32(value) || value < 0.0 || value > 1.0 { throw ArgumentOutOfRangeException("opacity") }
      opacityOffset = value - 1.0
    }
  }
  internal prop FillRule FillRule { get -> fillRule; init -> fillRule = checkRule(value, "FillRule") }
  internal prop ClipPathFillRule FillRule {
    get -> clipFillRule; init -> clipFillRule = checkRule(value, "ClipPathFillRule")
  }

  private func checkRule(v FillRule, name string) FillRule ->
    Enum.IsDefined(v) ? v : throw ArgumentOutOfRangeException(name)
}

internal class VectorNode {
  internal let style VectorNodeStyle
  internal prop Path VectorPath { get; }
  internal prop Key string? { get -> style.Key }
  internal prop Fill Paint? { get -> style.Fill }
  internal prop Stroke Stroke? { get -> style.Stroke }
  internal prop Transform Transform { get -> style.Transform }
  internal prop Opacity float64 { get -> style.Opacity }
  internal prop ClipPath VectorPath { get -> style.ClipPath }
  internal prop FillRule FillRule { get -> style.FillRule }
  internal prop ClipPathFillRule FillRule { get -> style.ClipPathFillRule }
  internal prop Children IReadOnlyList[VectorNode] { get; }
  internal let LocalColor Color?
  internal let Text VectorText?

  internal convenience init(path VectorPath, style VectorNodeStyle = default(VectorNodeStyle)) {
    init(path, style, []VectorNode{})
  }
  internal convenience init(children []VectorNode) {
    init(VectorPath.Empty, default(VectorNodeStyle), children)
  }

  internal init(
    path VectorPath, style VectorNodeStyle, children []VectorNode,
    localColor Color? = nil, text VectorText? = nil, trustedChildren bool = false
  ) {
    this.style = style
    Path = path
    LocalColor = localColor
    Text = text
    if trustedChildren {
      Children = Array.AsReadOnly(children)
      return
    }
    if Object.ReferenceEquals(children, nil) { throw ArgumentNullException("children") }
    let copy = [children.Length]VectorNode
    for i in 0 ... children.Length {
      if Object.ReferenceEquals(children[i], nil) {
        throw ArgumentException("children cannot contain nil", "children")
      }
      copy[i] = children[i]
    }
    Children = Array.AsReadOnly(copy)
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
  internal var ContourCount int32
  internal var CurveCount int32
  internal var PaintCount int32
  internal var StrokeCount int32
  internal var ClipCount int32

  internal init(
    viewBoxX float64, viewBoxY float64, viewBoxWidth float64,
    viewBoxHeight float64, roots []VectorNode, trustedNormalized bool = false
  ) {
    let chk = (v float64, pos bool, name string) -> {
      if !motionFiniteFloat32(v) || (pos && v <= 0.0) { throw ArgumentOutOfRangeException(name) }
    }
    chk(viewBoxX, false, "viewBoxX")
    chk(viewBoxY, false, "viewBoxY")
    chk(viewBoxWidth, true, "viewBoxWidth")
    chk(viewBoxHeight, true, "viewBoxHeight")
    if Object.ReferenceEquals(roots, nil) { throw ArgumentNullException("roots") }
    ViewBoxX = viewBoxX
    ViewBoxY = viewBoxY
    ViewBoxWidth = viewBoxWidth
    ViewBoxHeight = viewBoxHeight
    var eff = roots
    if !trustedNormalized {
      let active = List[VectorNode]()
      eff = [roots.Length]VectorNode
      for i in 0 ... roots.Length {
        if Object.ReferenceEquals(roots[i], nil) {
          throw ArgumentException("roots cannot contain nil", "roots")
        }
        eff[i] = prepNode(roots[i], viewBoxWidth, viewBoxHeight, 0, active)
      }
    }
    let nodes = List[VectorNode](eff)
    Roots = [eff.Length]int32
    for i in 0 ... eff.Length { Roots[i] = i }
    var q = 0
    while q < nodes.Count {
      for c in nodes[q++].Children { nodes.Add(c) }
    }
    Nodes = nodes.ToArray()
    PublicNodes = Array.AsReadOnly(Nodes)
    Parents = [Nodes.Length]int32
    FirstChildren = [Nodes.Length]int32
    ChildCounts = [Nodes.Length]int32
    Array.Fill(Parents, -1)
    Array.Fill(FirstChildren, -1)
    var next = eff.Length
    for i in 0 ... Nodes.Length {
      let n = Nodes[i]
      let cnt = n.Children.Count
      if cnt > 0 {
        FirstChildren[i] = next
        ChildCounts[i] = cnt
        for k in 0 ... cnt { Parents[next + k] = i }
        next += cnt
      }
      if n.Path.CommandCount != 0 {
        if let d = n.Path.payload && d.NormalizedQuadratics != nil {
          ContourCount += d.NormalizedOwner?.ContourCount ?? d.contours?.Length ?? 0
          CurveCount += d.NormalizedOwner?.QuadraticCount ?? d.quads?.Length ?? 0
        } else {
          let g = PathGeometry.For(n.Path)
          ContourCount += g.ContourCount
          CurveCount += g.QuadraticCount
        }
      }
      if n.Fill != nil { PaintCount++ }
      if let s = n.Stroke {
        PaintCount++
        StrokeCount++
        if s.Paint.Gradient != nil {
          throw NotSupportedException("Gradient vector strokes are not supported")
        }
      }
      if n.ClipPath.CommandCount != 0 { ClipCount++ }
    }
  }
}

private func prepNode(
  node VectorNode, vw float64, vh float64, depth int32, active List[VectorNode]
) VectorNode {
  if depth >= 1024 { throw InvalidOperationException("Vector asset render depth exceeded") }
  if active.Contains(node) { throw ArgumentException("Vector node graph contains a cycle", "roots") }
  active.Add(node)
  let src = node.Children
  var changed = false
  let children = [src.Count]VectorNode
  for i in 0 ... src.Count {
    if Object.ReferenceEquals(src[i], nil) {
      throw ArgumentException("children cannot contain nil", "children")
    }
    let norm = prepNode(src[i], vw, vh, depth + 1, active)
    children[i] = norm
    if !Object.ReferenceEquals(norm, src[i]) { changed = true }
  }
  active.RemoveAt(active.Count - 1)
  let (np, nc) = (normPath(node.Path, vw, vh), normPath(node.ClipPath, vw, vh))
  if !changed && Object.ReferenceEquals(np.payload, node.Path.payload)
    && Object.ReferenceEquals(nc.payload, node.ClipPath.payload) { return node }
  var st = node.style
  st.clipPath = nc
  return VectorNode(np, st, children, node.LocalColor, node.Text, trustedChildren: true)
}

private func normPath(path VectorPath, vw float64, vh float64) VectorPath {
  if path.CommandCount == 0 { return VectorPath.Empty }
  if let p = path.payload, let qs = p.NormalizedQuadratics, let cs = p.NormalizedContours
    && p.CurveSource == nil && p.NormalizedOwner == nil {
    return path.ViewBoxX == 0.0 && path.ViewBoxY == 0.0 && path.ViewBoxWidth == vw && path.ViewBoxHeight == vh
      ? path : VectorPath.CreateNormalizedTrusted(qs, cs, 0.0, 0.0, vw, vh, nil, p.HasClosedContour)
  }
  let g = PathGeometry.For(path)
  return VectorPath.CreateNormalizedTrusted(
    g.Quadratics.AsSpan(0, g.QuadraticCount).ToArray(), g.Contours.AsSpan(0, g.ContourCount).ToArray(),
    0.0, 0.0, vw, vh, path.payload?.CurveSource ?? path.payload, g.HasClosedContour)
}
