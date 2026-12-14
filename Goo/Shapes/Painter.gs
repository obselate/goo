package Goo

import System
import System.Collections.Generic

internal enum PainterCommandKind {
  Path = 0;
  ClipRectBegin = 1;
  ClipPathBegin = 2;
  ClipEnd = 3;
  TransformBegin = 4;
  TransformEnd = 5;
  Text = 6;
  Image = 7;
}

internal enum PainterScopeKind {
  None = 0;
  Clip = 1;
  Transform = 2;
}

internal data struct PainterScopeEntry(Kind PainterScopeKind, Token int32) { }

/// Restores a Painter clip or transform scope when disposed.
public struct PainterScope : IDisposable {
  private var painter Painter?
  private let kind PainterScopeKind
  private let token int32

  internal init(painter Painter, kind PainterScopeKind, token int32) {
    this.painter = painter
    this.kind = kind
    this.token = token
  }

  /// Pops the active clip or transform scope if it is still open.
  public func Dispose() {
    guard let active = painter else { return }
    painter = nil
    active.EndScope(kind, token)
  }
}

internal data struct PainterDrawCommand(
  Kind PainterCommandKind,
  Path VectorPath,
  Fill Paint?,
  Stroke Stroke?,
  Opacity float32,
  FillRule FillRule,
  Fit ContentFit,
  HasCustomBounds bool,
  BoundsX float32,
  BoundsY float32,
  BoundsW float32,
  BoundsH float32,
  HasSourceRect bool = false,
  SourceX float32 = 0.0F,
  SourceY float32 = 0.0F,
  SourceW float32 = 0.0F,
  SourceH float32 = 0.0F,
  ClipRadius float32 = 0.0F,
  TransformValue Transform = default(Transform),
  OriginX float32 = 0.0F,
  OriginY float32 = 0.0F,
  ResourceIndex int32 = -1
) { }

/// Immediate-style 2D vector, text, and image drawing surface passed to Shape((p, size) -> ...).
/// Commands are recorded into a retained per-node list in local element layout coordinates.
public class Painter {
  private let commands List[PainterDrawCommand] = List[PainterDrawCommand]()
  private let contour List[VectorPathCommand] = List[VectorPathCommand]()
  private let scratch List[VectorPathCommand] = List[VectorPathCommand]()
  private let scopeStack List[PainterScopeEntry] = List[PainterScopeEntry]()
  private let textNodes List[Node] = List[Node]()
  private let imageBindings List[ImageSourceBinding] = List[ImageSourceBinding]()
  private let activeImageBindings Dictionary[ImageSource, ImageSourceBinding] = Dictionary[ImageSource, ImageSourceBinding]()
  private let seenImages HashSet[ImageSource] = HashSet[ImageSource]()
  private var measureNode Node?
  private var ownerNode Node?
  private var ownerWindow Window?
  private var retainedInvalidated Action[ReconcileEffects]?
  private var fill Paint?
  private var stroke Stroke?
  private var opacity float64 = 1.0
  private var fillRule FillRule = FillRule.NonZero
  private var viewWidth float64 = 1.0
  private var viewHeight float64 = 1.0
  private var contentOriginX float32
  private var contentOriginY float32
  private var activeTextCount int32
  private var transformPushCount int32
  private var nextScopeToken int32
  private var cachedDraw Action[Painter, LayoutSize]?
  private var cachedWidth float32 = -1.0F
  private var cachedHeight float32 = -1.0F
  private var cachedOriginX float32 = Single.NaN
  private var cachedOriginY float32 = Single.NaN
  private var cachedPaintVersion uint64
  private var cachedStyleKey uint64

  internal init() { }

  internal prop Commands List[PainterDrawCommand] { get -> commands }
  internal prop HasText bool { get -> activeTextCount > 0 }
  internal prop HasImages bool { get -> imageBindings.Count > 0 }
  internal prop TransformPushCount int32 { get -> transformPushCount }

  internal func BindOwner(window Window?, invalidated Action[ReconcileEffects]?) {
    ownerWindow = window
    retainedInvalidated = invalidated
  }

  internal func TextNodeAt(index int32) Node -> textNodes[index]
  internal func ImageBindingAt(index int32) ImageSourceBinding -> imageBindings[index]

  /// Gets or sets the active fill paint for subsequent draw calls.
  public prop Fill Paint? {
    get -> fill
    set {
      flushContour()
      fill = value
    }
  }

  /// Gets or sets the active stroke for subsequent draw calls.
  public prop Stroke Stroke? {
    get -> stroke
    set {
      flushContour()
      stroke = value
    }
  }

  /// Gets or sets the active opacity multiplier from 0 through 1 for subsequent draw calls.
  public prop Opacity float64 {
    get -> opacity
    set {
      if !Double.IsFinite(value) || value < 0.0 || value > 1.0 {
        throw ArgumentOutOfRangeException("Opacity")
      }
      flushContour()
      opacity = value
    }
  }

  /// Gets or sets the active fill rule for subsequent draw calls.
  public prop FillRule FillRule {
    get -> fillRule
    set {
      if !Enum.IsDefined(value) { throw ArgumentOutOfRangeException("FillRule") }
      flushContour()
      fillRule = value
    }
  }

  internal func EnsureRecorded(draw Action[Painter, LayoutSize], width float32, height float32, paintVersion uint64) {
    EnsureRecorded(Node(), draw, width, height, 0.0F, 0.0F, paintVersion)
  }

  internal func EnsureRecorded(
    node Node,
    draw Action[Painter, LayoutSize],
    width float32,
    height float32,
    contentX float32,
    contentY float32,
    paintVersion uint64) {
    let styleKey = computeStyleKey(node)
    if Object.Equals(cachedDraw, draw) && cachedWidth == width
      && cachedHeight == height && cachedOriginX == contentX && cachedOriginY == contentY
      && cachedPaintVersion == paintVersion && cachedStyleKey == styleKey {
      return
    }
    ownerNode = node
    cachedDraw = draw
    cachedWidth = width
    cachedHeight = height
    cachedOriginX = contentX
    cachedOriginY = contentY
    cachedPaintVersion = paintVersion
    cachedStyleKey = styleKey
    commands.Clear()
    contour.Clear()
    scratch.Clear()
    scopeStack.Clear()
    imageBindings.Clear()
    seenImages.Clear()
    activeTextCount = 0
    transformPushCount = 0
    nextScopeToken = 0
    fill = nil
    stroke = nil
    opacity = 1.0
    fillRule = FillRule.NonZero
    contentOriginX = contentX
    contentOriginY = contentY
    viewWidth = width > 0.0F ? float64(width) : 1.0
    viewHeight = height > 0.0F ? float64(height) : 1.0
    if width > 0.0F && height > 0.0F {
      try {
        draw(this, LayoutSize(float64(width), float64(height)))
        flushContour()
      } finally {
        unwindAllScopes()
      }
    }
    pruneUnusedImageBindings()
    if activeTextCount < textNodes.Count {
      for i in activeTextCount ... textNodes.Count {
        TextLayouts.Dispose(textNodes[i])
      }
      textNodes.RemoveRange(activeTextCount, textNodes.Count - activeTextCount)
    }
  }

  internal func AreImagesSettled(scene ImageScene?) bool {
    guard let imgScene = scene else { return true }
    for i in 0 ... imageBindings.Count {
      if !imgScene.IsBindingSettled(imageBindings[i]) { return false }
    }
    return true
  }

  internal func ImageBindingStateKey(scene ImageScene?) uint64 {
    if imageBindings.Count == 0 { return 0uL }
    guard let imgScene = scene else { return 0uL }
    var key = 14695981039346656037uL
    for i in 0 ... imageBindings.Count {
      key = (key ^ imgScene.BindingStateKey(imageBindings[i])) * 1099511628211uL
    }
    return key
  }

  internal func Dispose() {
    commands.Clear()
    contour.Clear()
    scratch.Clear()
    scopeStack.Clear()
    imageBindings.Clear()
    seenImages.Clear()
    for binding in activeImageBindings.Values {
      binding.ReleaseRetainedFallback()
      binding.ReleaseSource()
    }
    activeImageBindings.Clear()
    for i in 0 ... textNodes.Count {
      TextLayouts.Dispose(textNodes[i])
    }
    textNodes.Clear()
    if let m = measureNode {
      TextLayouts.Dispose(m)
      measureNode = nil
    }
    activeTextCount = 0
    transformPushCount = 0
    ownerNode = nil
    ownerWindow = nil
    retainedInvalidated = nil
    cachedDraw = nil
  }

  /// Pushes a rectangular clip scope with optional corner radius in local coordinates.
  /// Dispose the returned PainterScope (with `using`) to restore the previous clip.
  public func Clip(rect ElementRect, radius float64 = 0.0) PainterScope {
    flushContour()
    if !Double.IsFinite(rect.X) || !Double.IsFinite(rect.Y) || !Double.IsFinite(rect.Width)
      || !Double.IsFinite(rect.Height) || !Double.IsFinite(radius) || radius < 0.0 {
      throw ArgumentOutOfRangeException("rect")
    }
    nextScopeToken++
    let token = nextScopeToken
    scopeStack.Add(PainterScopeEntry(PainterScopeKind.Clip, token))
    commands.Add(PainterDrawCommand(
      PainterCommandKind.ClipRectBegin, VectorPath.Empty, nil, nil, 1.0F, FillRule.NonZero,
      ContentFit.None, true, float32(rect.X), float32(rect.Y), float32(rect.Width), float32(rect.Height),
      ClipRadius: float32(radius)))
    return PainterScope(this, PainterScopeKind.Clip, token)
  }

  /// Pushes a vector path clip scope in local coordinates.
  /// Dispose the returned PainterScope (with `using`) to restore the previous clip.
  public func Clip(path VectorPath, fillRule FillRule = FillRule.NonZero) PainterScope {
    flushContour()
    if !Enum.IsDefined(fillRule) { throw ArgumentOutOfRangeException("fillRule") }
    nextScopeToken++
    let token = nextScopeToken
    scopeStack.Add(PainterScopeEntry(PainterScopeKind.Clip, token))
    commands.Add(PainterDrawCommand(
      PainterCommandKind.ClipPathBegin, path, nil, nil, 1.0F, fillRule,
      ContentFit.None, false, 0.0F, 0.0F, 0.0F, 0.0F))
    return PainterScope(this, PainterScopeKind.Clip, token)
  }

  /// Pushes an affine transform scope relative to origin in local coordinates.
  /// Dispose the returned PainterScope (with `using`) to restore the previous transform.
  public func Transform(transform Transform, origin Point = default(Point)) PainterScope {
    flushContour()
    if !Double.IsFinite(origin.X) || !Double.IsFinite(origin.Y) {
      throw ArgumentOutOfRangeException("origin")
    }
    nextScopeToken++
    let token = nextScopeToken
    transformPushCount++
    scopeStack.Add(PainterScopeEntry(PainterScopeKind.Transform, token))
    commands.Add(PainterDrawCommand(
      PainterCommandKind.TransformBegin, VectorPath.Empty, nil, nil, 1.0F, FillRule.NonZero,
      ContentFit.None, false, 0.0F, 0.0F, 0.0F, 0.0F,
      TransformValue: transform, OriginX: float32(origin.X), OriginY: float32(origin.Y)))
    return PainterScope(this, PainterScopeKind.Transform, token)
  }

  internal func EndScope(kind PainterScopeKind, token int32) {
    flushContour()
    var matchIndex = -1
    for i in (scopeStack.Count - 1) ... -1 {
      let entry = scopeStack[i]
      if entry.Token == token && entry.Kind == kind {
        matchIndex = i
        break
      }
    }
    if matchIndex < 0 { return }
    while scopeStack.Count > matchIndex {
      let top = scopeStack[scopeStack.Count - 1]
      scopeStack.RemoveAt(scopeStack.Count - 1)
      let endKind = if top.Kind == PainterScopeKind.Clip { PainterCommandKind.ClipEnd } else { PainterCommandKind.TransformEnd }
      commands.Add(PainterDrawCommand(
        endKind, VectorPath.Empty, nil, nil, 1.0F, FillRule.NonZero,
        ContentFit.None, false, 0.0F, 0.0F, 0.0F, 0.0F))
    }
  }

  private func unwindAllScopes() {
    while scopeStack.Count > 0 {
      let top = scopeStack[scopeStack.Count - 1]
      scopeStack.RemoveAt(scopeStack.Count - 1)
      let endKind = if top.Kind == PainterScopeKind.Clip { PainterCommandKind.ClipEnd } else { PainterCommandKind.TransformEnd }
      commands.Add(PainterDrawCommand(
        endKind, VectorPath.Empty, nil, nil, 1.0F, FillRule.NonZero,
        ContentFit.None, false, 0.0F, 0.0F, 0.0F, 0.0F))
    }
  }

  /// Measures text in local layout units using this Shape's inherited typography and DPI scale.
  public func MeasureText(text string, style Style? = nil, maxWidth float64? = nil) LayoutSize {
    if measureNode == nil { measureNode = Node{ Kind: NodeKind.Text } }
    return TextLayouts.MeasureStandalone(text, style, maxWidth, ownerNode, measureNode)
  }

  /// Draws text at position in local coordinates, inheriting typography and color from this Shape unless overridden by style.
  public func Text(text string, position Point, style Style? = nil) {
    flushContour()
    if Object.ReferenceEquals(text, nil) { throw ArgumentNullException("text") }
    if !Double.IsFinite(position.X) || !Double.IsFinite(position.Y) {
      throw ArgumentOutOfRangeException("position")
    }
    if text.Length == 0 || opacity <= 0.0 { return }
    let nodeIndex = acquireTextNode()
    let textNode = textNodes[nodeIndex]
    TextLayouts.PopulateScratchNode(textNode, text, style, ownerNode, false)
    let measured = TextLayouts.MeasureStandalone(text, style, nil, ownerNode, textNode)
    textNode.Rect = Rect{
      X: contentOriginX + float32(position.X),
      Y: contentOriginY + float32(position.Y),
      W: float32(measured.Width),
      H: float32(measured.Height),
    }
    commands.Add(PainterDrawCommand(
      PainterCommandKind.Text, VectorPath.Empty, nil, nil, float32(opacity), FillRule.NonZero,
      ContentFit.None, true, float32(position.X), float32(position.Y),
      float32(measured.Width), float32(measured.Height), ResourceIndex: nodeIndex))
  }

  /// Draws text inside bounds in local coordinates with wrapping, alignment, and trimming governed by style.
  public func Text(text string, bounds ElementRect, style Style? = nil) {
    flushContour()
    if Object.ReferenceEquals(text, nil) { throw ArgumentNullException("text") }
    if !Double.IsFinite(bounds.X) || !Double.IsFinite(bounds.Y)
      || !Double.IsFinite(bounds.Width) || !Double.IsFinite(bounds.Height) {
      throw ArgumentOutOfRangeException("bounds")
    }
    if text.Length == 0 || bounds.Width <= 0.0 || bounds.Height <= 0.0 || opacity <= 0.0 { return }
    let nodeIndex = acquireTextNode()
    let textNode = textNodes[nodeIndex]
    TextLayouts.PopulateScratchNode(textNode, text, style, ownerNode, true)
    textNode.Rect = Rect{
      X: contentOriginX + float32(bounds.X),
      Y: contentOriginY + float32(bounds.Y),
      W: float32(bounds.Width),
      H: float32(bounds.Height),
    }
    commands.Add(PainterDrawCommand(
      PainterCommandKind.Text, VectorPath.Empty, nil, nil, float32(opacity), FillRule.NonZero,
      ContentFit.None, true, float32(bounds.X), float32(bounds.Y),
      float32(bounds.Width), float32(bounds.Height), ResourceIndex: nodeIndex))
  }

  /// Draws an ImageSource into destination in local coordinates with optional source pixel crop and fit mode.
  public func Image(source ImageSource, destination ElementRect, sourceRect ElementRect? = nil,
    fit ContentFit = ContentFit.Fill) {
    flushContour()
    if Object.ReferenceEquals(source, nil) { throw ArgumentNullException("source") }
    if !Enum.IsDefined(fit) { throw ArgumentOutOfRangeException("fit") }
    if !Double.IsFinite(destination.X) || !Double.IsFinite(destination.Y)
      || !Double.IsFinite(destination.Width) || !Double.IsFinite(destination.Height) {
      throw ArgumentOutOfRangeException("destination")
    }
    if let crop = sourceRect {
      if !Double.IsFinite(crop.X) || !Double.IsFinite(crop.Y)
        || !Double.IsFinite(crop.Width) || !Double.IsFinite(crop.Height) {
        throw ArgumentOutOfRangeException("sourceRect")
      }
      if crop.Width <= 0.0 || crop.Height <= 0.0 { return }
    }
    if destination.Width <= 0.0 || destination.Height <= 0.0 || opacity <= 0.0 { return }
    let bindingIndex = acquireImageBinding(source)
    let hasCrop = sourceRect != nil
    let crop = sourceRect ?? ElementRect{}
    commands.Add(PainterDrawCommand(
      PainterCommandKind.Image, VectorPath.Empty, nil, nil, float32(opacity), FillRule.NonZero,
      fit, true, float32(destination.X), float32(destination.Y),
      float32(destination.Width), float32(destination.Height),
      HasSourceRect: hasCrop,
      SourceX: float32(crop.X), SourceY: float32(crop.Y),
      SourceW: float32(crop.Width), SourceH: float32(crop.Height),
      ResourceIndex: bindingIndex))
  }

  /// Draws a rectangle with optional corner radius.
  public func Rect(x float64, y float64, width float64, height float64, radius float64 = 0.0) {
    flushContour()
    if !Double.IsFinite(x) || !Double.IsFinite(y) || !Double.IsFinite(width) || !Double.IsFinite(height)
      || !Double.IsFinite(radius) || radius < 0.0 {
      throw ArgumentOutOfRangeException("width")
    }
    if width <= 0.0 || height <= 0.0 { return }
    scratch.Clear()
    VectorPath.appendRectCommands(scratch, x, y, width, height, radius)
    emitScratch()
  }

  /// Draws a rectangle with optional corner radius.
  public func Rect(rect ElementRect, radius float64 = 0.0) {
    Rect(rect.X, rect.Y, rect.Width, rect.Height, radius)
  }

  /// Draws a pill/capsule shape filling the given rectangle.
  public func Capsule(x float64, y float64, width float64, height float64) {
    Rect(x, y, width, height, Math.Min(Math.Max(0.0, width), Math.Max(0.0, height)) * 0.5)
  }

  /// Draws a pill/capsule shape filling the given rectangle.
  public func Capsule(rect ElementRect) {
    Capsule(rect.X, rect.Y, rect.Width, rect.Height)
  }

  /// Draws a circle centered at center with the given radius.
  public func Circle(center Point, radius float64) {
    Circle(center.X, center.Y, radius)
  }

  /// Draws a circle centered at (cx, cy) with the given radius.
  public func Circle(cx float64, cy float64, radius float64) {
    Ellipse(Point(cx, cy), radius, radius)
  }

  /// Draws an ellipse centered at center with radii (rx, ry).
  public func Ellipse(center Point, rx float64, ry float64) {
    flushContour()
    if !Double.IsFinite(center.X) || !Double.IsFinite(center.Y) || !Double.IsFinite(rx) || !Double.IsFinite(ry) {
      throw ArgumentOutOfRangeException("rx")
    }
    if rx <= 0.0 || ry <= 0.0 { return }
    scratch.Clear()
    VectorPath.appendEllipseCommands(scratch, center.X, center.Y, rx, ry)
    emitScratch()
  }

  /// Draws an annular ring with the given outer and inner radii.
  public func Ring(center Point, outerRadius float64, innerRadius float64) {
    flushContour()
    if !Double.IsFinite(center.X) || !Double.IsFinite(center.Y)
      || !Double.IsFinite(outerRadius) || !Double.IsFinite(innerRadius) {
      throw ArgumentOutOfRangeException("outerRadius")
    }
    if outerRadius <= 0.0 { return }
    scratch.Clear()
    VectorPath.appendEllipseCommands(scratch, center.X, center.Y, outerRadius, outerRadius)
    if innerRadius > 0.0 && innerRadius < outerRadius {
      VectorPath.appendEllipseCcwCommands(scratch, center.X, center.Y, innerRadius, innerRadius)
    }
    emitScratch()
  }

  /// Draws an open circular arc in degrees (0 is +X, positive sweeps clockwise).
  public func Arc(center Point, radius float64, startAngle float64, sweepAngle float64) {
    flushContour()
    if !Double.IsFinite(center.X) || !Double.IsFinite(center.Y) || !Double.IsFinite(radius)
      || !Double.IsFinite(startAngle) || !Double.IsFinite(sweepAngle) {
      throw ArgumentOutOfRangeException("radius")
    }
    if radius <= 0.0 || Math.Abs(sweepAngle) < 0.000001 { return }
    scratch.Clear()
    VectorPath.appendArcCommands(scratch, center.X, center.Y, radius, startAngle, sweepAngle, false)
    emitScratch()
  }

  /// Draws a closed pie wedge in degrees (0 is +X, positive sweeps clockwise).
  public func Pie(center Point, radius float64, startAngle float64, sweepAngle float64) {
    flushContour()
    if !Double.IsFinite(center.X) || !Double.IsFinite(center.Y) || !Double.IsFinite(radius)
      || !Double.IsFinite(startAngle) || !Double.IsFinite(sweepAngle) {
      throw ArgumentOutOfRangeException("radius")
    }
    if radius <= 0.0 || Math.Abs(sweepAngle) < 0.000001 { return }
    scratch.Clear()
    VectorPath.appendArcCommands(scratch, center.X, center.Y, radius, startAngle, sweepAngle, true)
    emitScratch()
  }

  /// Draws a straight line segment between two points.
  public func Line(from Point, to Point) {
    Line(from.X, from.Y, to.X, to.Y)
  }

  /// Draws a straight line segment from (x1, y1) to (x2, y2).
  public func Line(x1 float64, y1 float64, x2 float64, y2 float64) {
    flushContour()
    if !Double.IsFinite(x1) || !Double.IsFinite(y1) || !Double.IsFinite(x2) || !Double.IsFinite(y2) {
      throw ArgumentOutOfRangeException("x1")
    }
    scratch.Clear()
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.MoveTo, X1: x1, Y1: y1 })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.LineTo, X1: x2, Y1: y2 })
    emitScratch()
  }

  /// Draws a connected sequence of straight line segments.
  public func Polyline(points ReadOnlySpan[Point], closed bool = false) {
    flushContour()
    if points.Length < 2 { return }
    scratch.Clear()
    for i in 0 ... points.Length {
      let pt = points[i]
      if !Double.IsFinite(pt.X) || !Double.IsFinite(pt.Y) { throw ArgumentOutOfRangeException("points") }
      scratch.Add(VectorPathCommand{
        Kind: i == 0 ? VectorPathCommandKind.MoveTo : VectorPathCommandKind.LineTo,
        X1: pt.X, Y1: pt.Y,
      })
    }
    if closed { scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.Close }) }
    emitScratch()
  }

  /// Draws a connected sequence of straight line segments.
  public func Polyline(points IReadOnlyList[Point], closed bool = false) {
    if points == nil { throw ArgumentNullException("points") }
    let arr = [points.Count]Point
    for i in 0 ... points.Count { arr[i] = points[i] }
    Polyline(ReadOnlySpan[Point](arr), closed)
  }

  /// Draws a smooth Catmull-Rom curve passing through the given points.
  public func LineSmooth(points ReadOnlySpan[Point], closed bool = false) {
    flushContour()
    let n = points.Length
    if n < 2 { return }
    if n == 2 {
      Line(points[0], points[1])
      return
    }
    for i in 0 ... n {
      if !Double.IsFinite(points[i].X) || !Double.IsFinite(points[i].Y) {
        throw ArgumentOutOfRangeException("points")
      }
    }
    scratch.Clear()
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.MoveTo, X1: points[0].X, Y1: points[0].Y })
    let segCount = closed ? n : n - 1
    for i in 0 ... segCount {
      let p0 = points[closed ? (i - 1 + n) % n : Math.Max(0, i - 1)]
      let p1 = points[i]
      let p2 = points[(i + 1) % n]
      let p3 = points[closed ? (i + 2) % n : Math.Min(n - 1, i + 2)]
      let c1x = p1.X + (p2.X - p0.X) / 6.0
      let c1y = p1.Y + (p2.Y - p0.Y) / 6.0
      let c2x = p2.X - (p3.X - p1.X) / 6.0
      let c2y = p2.Y - (p3.Y - p1.Y) / 6.0
      scratch.Add(VectorPathCommand{
        Kind: VectorPathCommandKind.CubicTo,
        X1: c1x, Y1: c1y, X2: c2x, Y2: c2y, X3: p2.X, Y3: p2.Y,
      })
    }
    if closed { scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.Close }) }
    emitScratch()
  }

  /// Draws a smooth Catmull-Rom curve passing through the given points.
  public func LineSmooth(points IReadOnlyList[Point], closed bool = false) {
    if points == nil { throw ArgumentNullException("points") }
    let arr = [points.Count]Point
    for i in 0 ... points.Count { arr[i] = points[i] }
    LineSmooth(ReadOnlySpan[Point](arr), closed)
  }

  /// Draws a cubic Bezier curve from p0 to p1 with control points c1 and c2.
  public func Bezier(p0 Point, c1 Point, c2 Point, p1 Point) {
    flushContour()
    if !Double.IsFinite(p0.X) || !Double.IsFinite(p0.Y) || !Double.IsFinite(c1.X) || !Double.IsFinite(c1.Y)
      || !Double.IsFinite(c2.X) || !Double.IsFinite(c2.Y) || !Double.IsFinite(p1.X) || !Double.IsFinite(p1.Y) {
      throw ArgumentOutOfRangeException("p0")
    }
    scratch.Clear()
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.MoveTo, X1: p0.X, Y1: p0.Y })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.CubicTo, X1: c1.X, Y1: c1.Y, X2: c2.X, Y2: c2.Y, X3: p1.X, Y3: p1.Y })
    emitScratch()
  }

  /// Draws a quadratic Bezier curve from p0 to p1 with control point c.
  public func Quadratic(p0 Point, c Point, p1 Point) {
    flushContour()
    if !Double.IsFinite(p0.X) || !Double.IsFinite(p0.Y) || !Double.IsFinite(c.X) || !Double.IsFinite(c.Y)
      || !Double.IsFinite(p1.X) || !Double.IsFinite(p1.Y) {
      throw ArgumentOutOfRangeException("p0")
    }
    scratch.Clear()
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.MoveTo, X1: p0.X, Y1: p0.Y })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.QuadraticTo, X1: c.X, Y1: c.Y, X2: p1.X, Y2: p1.Y })
    emitScratch()
  }

  /// Draws a line with an open arrowhead at the destination point.
  public func Arrow(from Point, to Point, headSize float64 = 8.0) {
    flushContour()
    if !Double.IsFinite(from.X) || !Double.IsFinite(from.Y) || !Double.IsFinite(to.X) || !Double.IsFinite(to.Y)
      || !Double.IsFinite(headSize) || headSize < 0.0 {
      throw ArgumentOutOfRangeException("headSize")
    }
    let dx = to.X - from.X
    let dy = to.Y - from.Y
    let len = Math.Sqrt(dx * dx + dy * dy)
    if len <= 0.000001 { return }
    let ux = dx / len
    let uy = dy / len
    let hs = Math.Min(headSize, len)
    let angle = Math.PI / 6.0
    let cosA = Math.Cos(angle)
    let sinA = Math.Sin(angle)
    let lx = to.X - hs * (ux * cosA - uy * sinA)
    let ly = to.Y - hs * (uy * cosA + ux * sinA)
    let rx = to.X - hs * (ux * cosA + uy * sinA)
    let ry = to.Y - hs * (uy * cosA - ux * sinA)
    scratch.Clear()
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.MoveTo, X1: from.X, Y1: from.Y })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.LineTo, X1: to.X, Y1: to.Y })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.MoveTo, X1: lx, Y1: ly })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.LineTo, X1: to.X, Y1: to.Y })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.LineTo, X1: rx, Y1: ry })
    emitScratch()
  }

  /// Draws a closed triangle through vertices a, b, and c.
  public func Triangle(a Point, b Point, c Point) {
    flushContour()
    if !Double.IsFinite(a.X) || !Double.IsFinite(a.Y) || !Double.IsFinite(b.X) || !Double.IsFinite(b.Y)
      || !Double.IsFinite(c.X) || !Double.IsFinite(c.Y) {
      throw ArgumentOutOfRangeException("a")
    }
    scratch.Clear()
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.MoveTo, X1: a.X, Y1: a.Y })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.LineTo, X1: b.X, Y1: b.Y })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.LineTo, X1: c.X, Y1: c.Y })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.Close })
    emitScratch()
  }

  /// Draws a regular polygon centered at center with the given radius and side count.
  public func Polygon(center Point, radius float64, sides int32, rotationDegrees float64 = -90.0) {
    flushContour()
    if sides < 3 { throw ArgumentOutOfRangeException("sides") }
    if !Double.IsFinite(center.X) || !Double.IsFinite(center.Y) || !Double.IsFinite(radius)
      || !Double.IsFinite(rotationDegrees) {
      throw ArgumentOutOfRangeException("radius")
    }
    if radius <= 0.0 { return }
    scratch.Clear()
    VectorPath.appendPolygonCommands(scratch, center.X, center.Y, radius, sides, rotationDegrees)
    emitScratch()
  }

  /// Draws a star centered at center with outer/inner radii and point count.
  public func Star(center Point, outerRadius float64, innerRadius float64, points int32, rotationDegrees float64 = -90.0) {
    flushContour()
    if points < 2 { throw ArgumentOutOfRangeException("points") }
    if !Double.IsFinite(center.X) || !Double.IsFinite(center.Y) || !Double.IsFinite(outerRadius)
      || !Double.IsFinite(innerRadius) || !Double.IsFinite(rotationDegrees) {
      throw ArgumentOutOfRangeException("outerRadius")
    }
    if outerRadius <= 0.0 || innerRadius <= 0.0 { return }
    scratch.Clear()
    VectorPath.appendStarCommands(scratch, center.X, center.Y, outerRadius, innerRadius, points, rotationDegrees)
    emitScratch()
  }

  /// Draws a checkmark/tick inside bounds.
  public func Tick(bounds ElementRect) {
    flushContour()
    if bounds.Width <= 0.0 || bounds.Height <= 0.0 { return }
    scratch.Clear()
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.MoveTo, X1: bounds.X + bounds.Width * 0.18, Y1: bounds.Y + bounds.Height * 0.52 })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.LineTo, X1: bounds.X + bounds.Width * 0.42, Y1: bounds.Y + bounds.Height * 0.76 })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.LineTo, X1: bounds.X + bounds.Width * 0.84, Y1: bounds.Y + bounds.Height * 0.24 })
    emitScratch()
  }

  /// Draws an X cross inside bounds.
  public func Cross(bounds ElementRect) {
    flushContour()
    if bounds.Width <= 0.0 || bounds.Height <= 0.0 { return }
    scratch.Clear()
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.MoveTo, X1: bounds.X + bounds.Width * 0.2, Y1: bounds.Y + bounds.Height * 0.2 })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.LineTo, X1: bounds.X + bounds.Width * 0.8, Y1: bounds.Y + bounds.Height * 0.8 })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.MoveTo, X1: bounds.X + bounds.Width * 0.8, Y1: bounds.Y + bounds.Height * 0.2 })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.LineTo, X1: bounds.X + bounds.Width * 0.2, Y1: bounds.Y + bounds.Height * 0.8 })
    emitScratch()
  }

  /// Draws an immutable VectorPath in local coordinates.
  public func Path(path VectorPath) {
    flushContour()
    if path.CommandCount == 0 { return }
    if fill == nil && stroke == nil { return }
    commands.Add(PainterDrawCommand(PainterCommandKind.Path, path, fill, stroke, float32(opacity), fillRule, ContentFit.None, false, 0.0F, 0.0F, 0.0F, 0.0F))
  }

  /// Draws an immutable VectorPath fitted into bounds.
  public func Path(path VectorPath, bounds ElementRect, fit ContentFit = ContentFit.Contain) {
    flushContour()
    if !Enum.IsDefined(fit) { throw ArgumentOutOfRangeException("fit") }
    if path.CommandCount == 0 || bounds.Width <= 0.0 || bounds.Height <= 0.0 { return }
    if fill == nil && stroke == nil { return }
    commands.Add(PainterDrawCommand(PainterCommandKind.Path, path, fill, stroke, float32(opacity), fillRule, fit, true,
      float32(bounds.X), float32(bounds.Y), float32(bounds.Width), float32(bounds.Height)))
  }

  /// Begins a new freeform subpath at (x, y).
  public func MoveTo(x float64, y float64) {
    if !Double.IsFinite(x) || !Double.IsFinite(y) { throw ArgumentOutOfRangeException("x") }
    contour.Add(VectorPathCommand{ Kind: VectorPathCommandKind.MoveTo, X1: x, Y1: y })
  }

  /// Begins a new freeform subpath at point.
  public func MoveTo(point Point) { MoveTo(point.X, point.Y) }

  /// Appends a line segment to (x, y) on the current freeform subpath.
  public func LineTo(x float64, y float64) {
    if !Double.IsFinite(x) || !Double.IsFinite(y) { throw ArgumentOutOfRangeException("x") }
    contour.Add(VectorPathCommand{ Kind: VectorPathCommandKind.LineTo, X1: x, Y1: y })
  }

  /// Appends a line segment to point on the current freeform subpath.
  public func LineTo(point Point) { LineTo(point.X, point.Y) }

  /// Appends a quadratic Bezier segment to the current freeform subpath.
  public func QuadraticTo(controlX float64, controlY float64, x float64, y float64) {
    if !Double.IsFinite(controlX) || !Double.IsFinite(controlY) || !Double.IsFinite(x) || !Double.IsFinite(y) {
      throw ArgumentOutOfRangeException("x")
    }
    contour.Add(VectorPathCommand{ Kind: VectorPathCommandKind.QuadraticTo, X1: controlX, Y1: controlY, X2: x, Y2: y })
  }

  /// Appends a cubic Bezier segment to the current freeform subpath.
  public func CubicTo(controlX1 float64, controlY1 float64, controlX2 float64, controlY2 float64, x float64, y float64) {
    if !Double.IsFinite(controlX1) || !Double.IsFinite(controlY1) || !Double.IsFinite(controlX2)
      || !Double.IsFinite(controlY2) || !Double.IsFinite(x) || !Double.IsFinite(y) {
      throw ArgumentOutOfRangeException("x")
    }
    contour.Add(VectorPathCommand{
      Kind: VectorPathCommandKind.CubicTo,
      X1: controlX1, Y1: controlY1, X2: controlX2, Y2: controlY2, X3: x, Y3: y,
    })
  }

  /// Appends an elliptical arc segment to the current freeform subpath.
  public func ArcTo(radiusX float64, radiusY float64, rotationDegrees float64,
    largeArc bool, sweepClockwise bool, x float64, y float64) {
    if !Double.IsFinite(radiusX) || !Double.IsFinite(radiusY) || !Double.IsFinite(rotationDegrees)
      || !Double.IsFinite(x) || !Double.IsFinite(y) {
      throw ArgumentOutOfRangeException("radiusX")
    }
    contour.Add(VectorPathCommand{
      Kind: VectorPathCommandKind.ArcTo,
      X1: x, Y1: y, RadiusX: radiusX, RadiusY: radiusY,
      RotationDegrees: rotationDegrees, LargeArc: largeArc, SweepClockwise: sweepClockwise,
    })
  }

  /// Closes the current freeform subpath.
  public func ClosePath() {
    contour.Add(VectorPathCommand{ Kind: VectorPathCommandKind.Close })
  }

  internal func Close() {
    ClosePath()
  }

  internal func Flush() {
    flushContour()
  }

  private func acquireTextNode() int32 {
    let idx = activeTextCount
    activeTextCount++
    if idx >= textNodes.Count {
      textNodes.Add(Node{ Kind: NodeKind.Text })
    }
    return idx
  }

  private func acquireImageBinding(source ImageSource) int32 {
    seenImages.Add(source)
    var binding ImageSourceBinding
    if activeImageBindings.TryGetValue(source, out var existing) {
      binding = existing
    } else {
      let hostNode = ownerNode
      let invalidated = retainedInvalidated
      let created = ImageSourceBinding{ Mount: NodeMount(hostNode ?? Node()) }
      created.SetSourceChanged(() -> {
        if let current = created.Mount.Current {
          current.BumpScenePaintVersion()
          invalidated?.Invoke(ReconcileEffects.Paint)
        }
      })
      created.BindSource(source, ownerWindow)
      if created.Lease?.IsComplete != true {
        created.WatchSource((_ ImageSourceBindingToken) -> {
          if let current = created.Mount.Current {
            current.BumpScenePaintVersion()
            invalidated?.Invoke(ReconcileEffects.Paint)
          }
        })
      }
      activeImageBindings[source] = created
      binding = created
    }
    let idx = imageBindings.Count
    imageBindings.Add(binding)
    return idx
  }

  private func pruneUnusedImageBindings() {
    if activeImageBindings.Count == seenImages.Count { return }
    var stale List[ImageSource]? = nil
    for key in activeImageBindings.Keys {
      if !seenImages.Contains(key) {
        let list = stale ?? List[ImageSource]()
        stale = list
        list.Add(key)
      }
    }
    if let toRemove = stale {
      for i in 0 ... toRemove.Count {
        let key = toRemove[i]
        if activeImageBindings.TryGetValue(key, out var binding) {
          binding.ReleaseRetainedFallback()
          binding.ReleaseSource()
          activeImageBindings.Remove(key)
        }
      }
    }
  }

  private func computeStyleKey(node Node) uint64 {
    var h = 14695981039346656037uL
    let p = 1099511628211uL
    h = (h ^ uint64(node.Color.ToPackedRgba())) * p
    h = (h ^ uint64(uint32(BitConverter.SingleToInt32Bits(node.FontSize.Px)))) * p
    h = (h ^ uint64(uint32(BitConverter.SingleToInt32Bits(node.TextScaleFactor)))) * p
    h = (h ^ uint64(uint32(BitConverter.SingleToInt32Bits(node.LogicalLayout.Density)))) * p
    h = (h ^ uint64(node.FontWeight)) * p
    h = (h ^ uint64(int32(node.FontStyle))) * p
    h = (h ^ uint64(uint32(node.FontFamily.GetHashCode(StringComparison.Ordinal)))) * p
    h = (h ^ uint64(FontRegistry.Generation)) * p
    return h
  }

  private func flushContour() {
    if contour.Count == 0 { return }
    if fill != nil || stroke != nil {
      let path = VectorPath.Create(contour.ToArray(), 0.0, 0.0, viewWidth, viewHeight)
      commands.Add(PainterDrawCommand(PainterCommandKind.Path, path, fill, stroke, float32(opacity), fillRule, ContentFit.None, false, 0.0F, 0.0F, 0.0F, 0.0F))
    }
    contour.Clear()
  }

  private func emitScratch() {
    if scratch.Count == 0 || (fill == nil && stroke == nil) { return }
    let path = VectorPath.Create(scratch.ToArray(), 0.0, 0.0, viewWidth, viewHeight)
    commands.Add(PainterDrawCommand(PainterCommandKind.Path, path, fill, stroke, float32(opacity), fillRule, ContentFit.None, false, 0.0F, 0.0F, 0.0F, 0.0F))
  }
}
