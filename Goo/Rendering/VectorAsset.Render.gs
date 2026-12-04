package Goo

import System
import System.Collections.Generic

internal open class VectorGradientBase : Gradient, IStyleGradient {
  protected let stops []GradientStop
  protected let stopView IReadOnlyList[GradientStop]
  protected let currentColorStops ([]bool)?
  protected var p0 float64
  protected var p1 float64
  protected var p2 float64
  protected var p3 float64
  protected let kindTag int32
  protected var contentHash int32

  public prop Stops IReadOnlyList[GradientStop] { get -> stopView }
  internal prop CurrentColorStops ([]bool)? { get -> currentColorStops }
  internal prop ContentHashForCache int32 { get -> contentHash }

  protected init(kindTag int32, p0 float64, p1 float64, p2 float64, p3 float64,
    stops []GradientStop, currentColorStops ([]bool)?) {
      this.kindTag = kindTag
      this.p0 = p0
      this.p1 = p1
      this.p2 = p2
      this.p3 = p3
      this.stops = validateGradientStops(stops)
      this.currentColorStops = currentColorStops
      stopView = Array.AsReadOnly(this.stops)
      contentHash = computeGradientContentHash4(kindTag, p0, p1, p2, p3, this.stops)
    }

  protected init(source VectorGradientBase) {
    kindTag = source.kindTag
    p0 = source.p0
    p1 = source.p1
    p2 = source.p2
    p3 = source.p3
    stops = cloneGradientStops(source.stops)
    currentColorStops = source.currentColorStops
    stopView = Array.AsReadOnly(stops)
    contentHash = source.contentHash
  }

  func (IStyleGradient) SameGeometry(other Gradient) bool ->
    if other is VectorGradientBase target {
      kindTag == target.kindTag && p0 == target.p0 && p1 == target.p1 && p2 == target.p2 && p3 == target.p3
    } else { false }

  internal open func CloneGradient() Gradient;

  func (IStyleGradient) CloneForTransition() Gradient -> CloneGradient()

  func (IStyleGradient) SampleTransition(from Gradient, to Gradient, t float64) {
    let a = cast[VectorGradientBase](from)
    let b = cast[VectorGradientBase](to)
    p0 = a.p0 + (b.p0 - a.p0) * t
    p1 = a.p1 + (b.p1 - a.p1) * t
    p2 = a.p2 + (b.p2 - a.p2) * t
    p3 = a.p3 + (b.p3 - a.p3) * t
    interpolateGradientStops(a.stops, b.stops, stops, t)
    contentHash = computeGradientContentHash4(kindTag, p0, p1, p2, p3, stops)
  }
}

internal sealed class VectorLinearGradient : VectorGradientBase {
  internal prop X0 float64 { get -> p0 }
  internal prop Y0 float64 { get -> p1 }
  internal prop X1 float64 { get -> p2 }
  internal prop Y1 float64 { get -> p3 }

  internal init(x0 float64, y0 float64, x1 float64, y1 float64,
    stops []GradientStop, currentColorStops ([]bool)? = nil)
    : base(3, x0, y0, x1, y1, stops, currentColorStops) { }

  private init(source VectorLinearGradient) : base(source) { }

  internal override func CloneGradient() Gradient -> VectorLinearGradient(this)
}

internal sealed class VectorRadialGradient : VectorGradientBase {
  internal prop CenterX float64 { get -> p0 }
  internal prop CenterY float64 { get -> p1 }
  internal prop RadiusX float64 { get -> p2 }
  internal prop RadiusY float64 { get -> p3 }

  internal init(centerX float64, centerY float64, radiusX float64, radiusY float64,
    stops []GradientStop, currentColorStops ([]bool)? = nil)
    : base(4, centerX, centerY, radiusX, radiusY, stops, currentColorStops) { }

  private init(source VectorRadialGradient) : base(source) { }

  internal override func CloneGradient() Gradient -> VectorRadialGradient(this)
}

internal sealed class NodeVectorState {
  internal var Source VectorAsset?
  internal var Fit ShapeFit
  internal var Playing bool = true
  internal var Player VectorAnimationPlayer?

  internal func DisposePlayer() {
    if let player = Player {
      Player = nil
      player.Dispose()
    }
  }
}

internal class VectorLayouts {
  shared {
    internal func Ensure(n Node) NodeVectorState {
      let rare = NodeRareStyle.Ensure(n)
      if let existing = rare.Vector {
        n.HasVectorState = true
        return existing
      }
      let created = NodeVectorState()
      rare.Vector = created
      n.HasVectorState = true
      return created
    }

    internal func Dispose(n Node) {
      if let rare = n.RareStyle {
        if let state = rare.Vector {
          state.DisposePlayer()
          state.Source = nil
          rare.Vector = nil
          NodeRareStyle.Prune(n)
        }
      }
      n.HasVectorState = false
      n.ImageIntrinsicWidth = 0.0F
      n.ImageIntrinsicHeight = 0.0F
    }
  }
}

internal sealed class VectorAssetRenderHandles {
  internal let Nodes []ElementHandle?
  internal let Shapes []ElementHandle?

  internal init(nodeCount int32) {
    Nodes = [nodeCount]ElementHandle?
    Shapes = [nodeCount]ElementHandle?
  }
}

/// Owns an immutable vector document shared by authored and runtime SVG assets.
public class VectorAsset {
  private const MaxRenderDepth int32 = 1024
  private let document VectorAssetDocument
  private let animation VectorAssetAnimation?

  /// Snapshots a vector document whose paths use the supplied view-box coordinate space.
  public init(viewBoxX float64, viewBoxY float64, viewBoxWidth float64,
    viewBoxHeight float64, roots []VectorNode) {
      document = VectorAssetDocument(viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight, roots)
      animation = nil
    }

  internal init(viewBoxX float64, viewBoxY float64, viewBoxWidth float64,
    viewBoxHeight float64, roots []VectorNode, trustedNormalized bool) {
      document = VectorAssetDocument(viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight, roots, trustedNormalized)
      animation = nil
    }

  internal init(viewBoxX float64, viewBoxY float64, viewBoxWidth float64,
    viewBoxHeight float64, roots []VectorNode, animation VectorAssetAnimation,
    trustedNormalized bool = false) {
      document = VectorAssetDocument(viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight, roots, trustedNormalized)
      if animation.Nodes.Length != document.Nodes.Length {
        throw ArgumentException("Animation node count does not match the vector asset", "animation")
      }
      this.animation = animation
    }

  /// Gets the view-box x origin.
  public prop ViewBoxX float64 { get -> document.ViewBoxX }
  /// Gets the view-box y origin.
  public prop ViewBoxY float64 { get -> document.ViewBoxY }
  /// Gets the view-box width.
  public prop ViewBoxWidth float64 { get -> document.ViewBoxWidth }
  /// Gets the view-box height.
  public prop ViewBoxHeight float64 { get -> document.ViewBoxHeight }
  /// Gets the immutable flattened node sequence.
  public prop Nodes IReadOnlyList[VectorNode] { get -> document.PublicNodes }
  /// Gets the node count.
  public prop NodeCount int32 { get -> document.Nodes.Length }
  /// Gets the contour count.
  public prop ContourCount int32 { get -> document.ContourCount }
  /// Gets the quadratic curve count.
  public prop CurveCount int32 { get -> document.CurveCount }
  /// Gets the paint count.
  public prop PaintCount int32 { get -> document.PaintCount }
  /// Gets the stroke count.
  public prop StrokeCount int32 { get -> document.StrokeCount }
  /// Gets the clip count.
  public prop ClipCount int32 { get -> document.ClipCount }

  /// Returns the immutable node at a flattened document index.
  public func NodeAt(index int32) VectorNode {
    if index < 0 || index >= document.Nodes.Length {
      throw ArgumentOutOfRangeException("index")
    }
    return document.Nodes[index]
  }

  /// Returns a node path in the document coordinate space.
  public func PathForNode(index int32) VectorPath -> NodeAt(index).Path

  internal func PlayerNodeAt(index int32) VectorAnimationNode -> motion().Nodes[index]
  internal func PlayerPaintAt(index int32) VectorAnimationPaint -> motion().Paints[index]
  internal func PlayerStrokeAt(index int32) VectorAnimationStroke -> motion().Strokes[index]
  internal func PlayerTrackAt(index int32) VectorAnimationTrack -> motion().Tracks[index]
  internal func PlayerMorphCurveAt(index int32) VectorAnimationCurve -> motion().MorphCurves[index]
  internal func PlayerKeyframeAt(index int32) VectorAnimationKeyframe -> motion().Keyframes[index]
  internal func PlayerDashValueAt(index int32) float32 -> motion().DashValues[index]

  internal func PlayerMutablePathForNode(index int32) VectorPath {
    let geometry = PathGeometry.For(document.Nodes[index].Path)
    let mutableOwner = VectorPathNormalizedOwner(geometry.QuadraticCount,
      geometry.ContourCount, 0.0, 0.0, document.ViewBoxWidth, document.ViewBoxHeight)
    mutableOwner.Update(geometry.Quadratics, geometry.QuadraticCount,
      geometry.Contours, geometry.ContourCount)
    return VectorPath.CreateMutableNormalized(mutableOwner, 0.0, 0.0,
      document.ViewBoxWidth, document.ViewBoxHeight)
  }

  internal prop HasPlaybackTracks bool {
    get -> animation != nil && animation.Tracks.Length != 0
  }

  internal prop PlaybackTrackCount int32 {
    get -> animation?.Tracks.Length ?? 0
  }

  internal prop PlaybackPaintCount int32 { get -> motion().Paints.Length }
  internal prop PlaybackStrokeCount int32 { get -> motion().Strokes.Length }

  internal func BuildStaticTree(
    fit ShapeFit = ShapeFit.Contain,
    handles VectorAssetRenderHandles? = nil
  ) Container {
    let result = Container{
      Width: Percent(100.0),
      Height: Percent(100.0),
      Position: PositionType.Relative,
      AspectRatio: document.ViewBoxWidth / document.ViewBoxHeight,
    }
    result.Children.Add(BuildVectorViewport(fit, handles))
    return result
  }

  internal func BuildVectorViewport(
    fit ShapeFit,
    handles VectorAssetRenderHandles? = nil
  ) Container {
    let content = Container{
      Width: document.ViewBoxWidth,
      Height: document.ViewBoxHeight,
      Position: PositionType.Absolute,
      Left: 0.0,
      Top: 0.0,
      TransformOriginX: Percent(0.0),
      TransformOriginY: Percent(0.0),
      Transform: ViewBoxTransform(),
      VectorViewport: VectorViewport{
        NativeWidth: document.ViewBoxWidth,
        NativeHeight: document.ViewBoxHeight,
        Fit: fit,
      },
    }
    if handles == nil && document.Roots.Length == 1 {
      let rootIndex = document.Roots[0]
      let rootNode = document.Nodes[rootIndex]
      if canElideRootGroup(rootNode) {
        let first = document.FirstChildren[rootIndex]
        if first >= 0 {
          for childIndex in first ... first + document.ChildCounts[rootIndex] {
            content.Children.Add(BuildNode(childIndex, 1, ShapeFit.Fill, nil))
          }
        }
        return content
      }
    }
    for index in document.Roots {
      content.Children.Add(BuildNode(index, 0, ShapeFit.Fill, handles))
    }
    return content
  }

  private func canElideRootGroup(node VectorNode) bool ->
    node.Path.CommandCount == 0 && node.Text == nil && node.ClipPath.CommandCount == 0
      && node.Opacity == 1.0 && node.LocalColor == nil && isIdentityPanelTransform(node.Transform)

  private func isIdentityPanelTransform(t PanelTransform) bool ->
    (t.TranslateX.Unit == LengthUnit.Unset || (t.TranslateX.Unit == LengthUnit.Px && t.TranslateX.Value == 0.0F))
      && (t.TranslateY.Unit == LengthUnit.Unset || (t.TranslateY.Unit == LengthUnit.Px && t.TranslateY.Value == 0.0F))
      && t.Rotate == 0.0 && t.Scale == 1.0 && t.ScaleX == 1.0 && t.ScaleY == 1.0
      && t.SkewX == 0.0 && t.SkewY == 0.0

  private func isStrokeVisible(index int32, stroke VectorStroke?) bool {
    guard let active = stroke else { return false }
    if active.Width > 0.0 { return true }
    guard let current = animation else { return false }
    let source = current.Nodes[index]
    if !source.HasStroke { return false }
    let animatedStroke = current.Strokes[int32(source.StrokeIndex)]
    if !animatedStroke.HasTrack { return false }
    let track = current.Tracks[int32(animatedStroke.TrackIndex)]
    for frame in int32(track.KeyframeStart) ... int32(track.KeyframeStart + track.KeyframeCount) {
      if current.Keyframes[frame].A > 0.0F { return true }
    }
    return false
  }

  private func BuildNode(
    index int32,
    depth int32,
    fit ShapeFit,
    handles VectorAssetRenderHandles?
  ) Blob {
    if depth >= MaxRenderDepth {
      throw InvalidOperationException("Vector asset render depth exceeded")
    }
    let node = document.Nodes[index]
    let childCount = document.ChildCounts[index]
    let hasGeometry = node.Path.CommandCount != 0
    let strokeVisible = hasGeometry && isStrokeVisible(index, node.Stroke)
    let hasFill = hasGeometry && node.Fill != nil
    let hasShape = hasFill || strokeVisible
    let hasClip = node.ClipPath.CommandCount != 0
    let nodeKey = node.Key ?? "node-" + index.ToString()

    if childCount == 0 && node.Text == nil && hasShape {
      let handle = allocateHandle(handles, index, true)
      let shape = Shape{
        Key: nodeKey,
        Handle: handle,
        Path: node.Path,
        Fit: fit,
        FillRule: node.FillRule,
        Fill: hasFill ? node.Fill : nil,
        Stroke: strokeVisible ? node.Stroke : nil,
        Width: Percent(100.0),
        Height: Percent(100.0),
        Position: PositionType.Absolute,
        Left: 0.0,
        Top: 0.0,
        TransformOriginX: Percent(0.0),
        TransformOriginY: Percent(0.0),
        Transform: node.Transform,
        Opacity: node.Opacity,
        StrokeInset: false,
      }
      if hasClip {
        shape.ClipPath = node.ClipPath
        shape.ClipPathFit = fit
        shape.ClipPathFillRule = node.ClipPathFillRule
      }
      if let localColor = node.LocalColor { shape.Color = localColor }
      return shape
    }

    if childCount == 0 && !hasShape {
      if let text = node.Text {
        let needsWrapper = !isIdentityPanelTransform(node.Transform) || hasClip
        let textBlob = BuildTextBlob(text, node.LocalColor)
        if !needsWrapper {
          textBlob.Key = nodeKey
          textBlob.Handle = allocateHandle(handles, index, false)
          if node.Opacity != 1.0 { textBlob.Opacity = node.Opacity }
          return textBlob
        }
        let wrapper = Container{
          Key: nodeKey,
          Handle: allocateHandle(handles, index, false),
          Width: Percent(100.0),
          Height: Percent(100.0),
          Position: PositionType.Absolute,
          Left: 0.0,
          Top: 0.0,
          TransformOriginX: Percent(0.0),
          TransformOriginY: Percent(0.0),
          Transform: node.Transform,
          Opacity: node.Opacity,
          textBlob,
        }
        if hasClip {
          wrapper.ClipPath = node.ClipPath
          wrapper.ClipPathFit = fit
          wrapper.ClipPathFillRule = node.ClipPathFillRule
        }
        if let localColor = node.LocalColor { wrapper.Color = localColor }
        return wrapper
      }
    }

    let result = Container{
      Key: nodeKey,
      Handle: allocateHandle(handles, index, false),
      Width: Percent(100.0),
      Height: Percent(100.0),
      Position: PositionType.Absolute,
      Left: 0.0,
      Top: 0.0,
      TransformOriginX: Percent(0.0),
      TransformOriginY: Percent(0.0),
      Transform: node.Transform,
      Opacity: node.Opacity,
    }
    if hasClip {
      result.ClipPath = node.ClipPath
      result.ClipPathFit = fit
      result.ClipPathFillRule = node.ClipPathFillRule
    }
    if let localColor = node.LocalColor { result.Color = localColor }
    if hasShape {
      let shapeHandle = if let targetHandles = handles {
        let created = ElementHandle()
        targetHandles.Shapes[index] = created
        created
      } else { nil }
      result.Children.Add(Shape{
        Key: "shape-" + index.ToString(),
        Handle: shapeHandle,
        Path: node.Path,
        Fit: fit,
        FillRule: node.FillRule,
        Fill: hasFill ? node.Fill : nil,
        Stroke: strokeVisible ? node.Stroke : nil,
        Width: Percent(100.0),
        Height: Percent(100.0),
        Position: PositionType.Absolute,
        Left: 0.0,
        Top: 0.0,
        StrokeInset: false,
      })
    }
    if let text = node.Text {
      result.Children.Add(BuildTextBlob(text, nil))
    }
    let firstChild = document.FirstChildren[index]
    if firstChild >= 0 {
      for childIndex in firstChild ... firstChild + childCount {
        result.Children.Add(BuildNode(childIndex, depth + 1, fit, handles))
      }
    }
    return result
  }

  private func allocateHandle(handles VectorAssetRenderHandles?, index int32, alsoShape bool) ElementHandle? {
    guard let target = handles else { return nil }
    let created = ElementHandle()
    target.Nodes[index] = created
    if alsoShape { target.Shapes[index] = created }
    return created
  }

  private func BuildTextBlob(text VectorText, localColor Color?) Text {
    let blob = if let spans = text.Spans {
      let built = [spans.Length]TextSpan
      for i in 0 ... spans.Length {
        let s = spans[i]
        let spanStyle = Style{
          FontSize: s.FontSize,
          FontWeight: s.FontWeight,
          FontStyle: s.FontStyle,
          TextDecoration: s.Decoration,
        }
        if let fam = s.FontFamily { spanStyle.FontFamily = fam }
        if s.LetterSpacing != 0.0 { spanStyle.LetterSpacing = s.LetterSpacing }
        if let fill = s.Fill && !fill.IsCurrentColor { spanStyle.Color = fill.Color }
        else if s.Fill == nil { spanStyle.Color = Color.Transparent }
        if s.StrokeWidth > 0.0 && s.StrokeColor.A > 0.0F {
          spanStyle.TextStrokeWidth = s.StrokeWidth
          spanStyle.TextStrokeColor = s.StrokeColor
        }
        built[i] = TextSpan(s.Content, spanStyle)
      }
      Text(built)
    } else {
      Text(text.Content)
    }
    blob.SvgTextMode = text.Baseline == VectorTextBaseline.Alphabetic ? uint8(2) : uint8(1)
    blob.Position = PositionType.Absolute
    blob.Left = text.X
    blob.Top = text.Y
    blob.TextWrap = TextWrap.NoWrap
    blob.FontSize = text.FontSize
    blob.FontWeight = text.FontWeight
    blob.FontStyle = text.FontStyle
    blob.TextDecoration = text.Decoration
    if let fam = text.FontFamily { blob.FontFamily = fam }
    if text.LetterSpacing != 0.0 { blob.LetterSpacing = text.LetterSpacing }
    if let fill = text.Fill {
      if !fill.IsCurrentColor { blob.Color = fill.Color }
      else if let explicit = localColor { blob.Color = explicit.WithAlpha(float64(explicit.A * fill.Color.A)) }
    } else {
      blob.Color = Color.Transparent
    }
    if text.StrokeWidth > 0.0 && text.StrokeColor.A > 0.0F {
      blob.TextStrokeWidth = text.StrokeWidth
      blob.TextStrokeColor = text.StrokeColor
    }
    let tx = switch text.Anchor {
      case VectorTextAnchor.Middle: Percent(-50.0)
      case VectorTextAnchor.End: Percent(-100.0)
      default: Length{}
    }
    let ty = text.Baseline == VectorTextBaseline.Central ? Percent(-50.0) : Length{}
    if tx.Unit != LengthUnit.Unset || ty.Unit != LengthUnit.Unset {
      blob.TransformOriginX = Percent(0.0)
      blob.TransformOriginY = Percent(0.0)
      blob.Transform = PanelTransform{ TranslateX: tx, TranslateY: ty }
    }
    return blob
  }

  private func ViewBoxTransform() PanelTransform -> PanelTransform {
    TranslateX: -document.ViewBoxX,
    TranslateY: -document.ViewBoxY,
  }

  private func motion() VectorAssetAnimation {
    guard let current = animation else {
      throw InvalidOperationException("Authored vector assets have no playback data")
    }
    return current
  }
}
