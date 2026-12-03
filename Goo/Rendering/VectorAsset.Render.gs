package Goo

import System
import System.Collections.Generic

internal sealed class VectorLinearGradient : Gradient, IStyleGradient {
  private let stops []GradientStop
  private let stopView IReadOnlyList[GradientStop]
  private var x0 float64
  private var y0 float64
  private var x1 float64
  private var y1 float64
  private var contentHash int32

  public prop Stops IReadOnlyList[GradientStop]{ get -> stopView }
  internal prop X0 float64{ get -> x0 }
  internal prop Y0 float64{ get -> y0 }
  internal prop X1 float64{ get -> x1 }
  internal prop Y1 float64{ get -> y1 }
  internal prop ContentHashForCache int32{ get -> contentHash }

  internal init(x0 float64, y0 float64, x1 float64, y1 float64,
    stops []GradientStop) {
      this.x0 = x0
      this.y0 = y0
      this.x1 = x1
      this.y1 = y1
      this.stops = validateGradientStops(stops)
      stopView = Array.AsReadOnly(this.stops)
      contentHash = computeGradientContentHash4(3, x0, y0, x1, y1, this.stops)
    }

  internal init(source VectorLinearGradient) {
    x0 = source.x0
    y0 = source.y0
    x1 = source.x1
    y1 = source.y1
    stops = cloneGradientStops(source.stops)
    stopView = Array.AsReadOnly(stops)
    contentHash = source.contentHash
  }

  func (IStyleGradient) SameGeometry(other Gradient) bool ->
    if other is VectorLinearGradient target {
      x0 == target.x0 && y0 == target.y0 && x1 == target.x1 && y1 == target.y1
    } else { false }

  func (IStyleGradient) CloneForTransition() Gradient -> VectorLinearGradient(this)

  func (IStyleGradient) SampleTransition(from Gradient, to Gradient, t float64) {
    let a = cast[VectorLinearGradient](from)
    let b = cast[VectorLinearGradient](to)
    x0 = a.x0 + (b.x0 - a.x0) * t
    y0 = a.y0 + (b.y0 - a.y0) * t
    x1 = a.x1 + (b.x1 - a.x1) * t
    y1 = a.y1 + (b.y1 - a.y1) * t
    interpolateGradientStops(a.stops, b.stops, stops, t)
    contentHash = computeGradientContentHash4(3, x0, y0, x1, y1, stops)
  }
}

internal sealed class VectorRadialGradient : Gradient, IStyleGradient {
  private let stops []GradientStop
  private let stopView IReadOnlyList[GradientStop]
  private var centerX float64
  private var centerY float64
  private var radiusX float64
  private var radiusY float64
  private var contentHash int32

  public prop Stops IReadOnlyList[GradientStop]{ get -> stopView }
  internal prop CenterX float64{ get -> centerX }
  internal prop CenterY float64{ get -> centerY }
  internal prop RadiusX float64{ get -> radiusX }
  internal prop RadiusY float64{ get -> radiusY }
  internal prop ContentHashForCache int32{ get -> contentHash }

  internal init(centerX float64, centerY float64, radiusX float64,
    radiusY float64, stops []GradientStop) {
      this.centerX = centerX
      this.centerY = centerY
      this.radiusX = radiusX
      this.radiusY = radiusY
      this.stops = validateGradientStops(stops)
      stopView = Array.AsReadOnly(this.stops)
      contentHash = computeGradientContentHash4(4, centerX, centerY, radiusX, radiusY, this.stops)
    }

  internal init(source VectorRadialGradient) {
    centerX = source.centerX
    centerY = source.centerY
    radiusX = source.radiusX
    radiusY = source.radiusY
    stops = cloneGradientStops(source.stops)
    stopView = Array.AsReadOnly(stops)
    contentHash = source.contentHash
  }

  func (IStyleGradient) SameGeometry(other Gradient) bool ->
    if other is VectorRadialGradient target {
      centerX == target.centerX && centerY == target.centerY
        && radiusX == target.radiusX && radiusY == target.radiusY
    } else { false }

  func (IStyleGradient) CloneForTransition() Gradient -> VectorRadialGradient(this)

  func (IStyleGradient) SampleTransition(from Gradient, to Gradient, t float64) {
    let a = cast[VectorRadialGradient](from)
    let b = cast[VectorRadialGradient](to)
    centerX = a.centerX + (b.centerX - a.centerX) * t
    centerY = a.centerY + (b.centerY - a.centerY) * t
    radiusX = a.radiusX + (b.radiusX - a.radiusX) * t
    radiusY = a.radiusY + (b.radiusY - a.radiusY) * t
    interpolateGradientStops(a.stops, b.stops, stops, t)
    contentHash = computeGradientContentHash4(4, centerX, centerY, radiusX, radiusY, stops)
  }
}

internal sealed class VectorAssetRenderHandles {
  internal let Nodes []ElementHandle?
  internal let Fills []ElementHandle?
  internal let Strokes []ElementHandle?

  internal init(nodeCount int32) {
    Nodes = [nodeCount]ElementHandle?
    Fills = [nodeCount]ElementHandle?
    Strokes = [nodeCount]ElementHandle?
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
      document = VectorAssetDocument(viewBoxX, viewBoxY, viewBoxWidth,
        viewBoxHeight, roots)
      animation = nil
    }

  internal init(viewBoxX float64, viewBoxY float64, viewBoxWidth float64,
    viewBoxHeight float64, roots []VectorNode, animation VectorAssetAnimation) {
      document = VectorAssetDocument(viewBoxX, viewBoxY, viewBoxWidth,
        viewBoxHeight, roots)
      if animation.Nodes.Length != document.Nodes.Length {
        throw ArgumentException("Animation node count does not match the vector asset", "animation")
      }
      this.animation = animation
  }
  /// Gets the view-box x origin.
  public prop ViewBoxX float64{ get -> document.ViewBoxX }
  /// Gets the view-box y origin.
  public prop ViewBoxY float64{ get -> document.ViewBoxY }
  /// Gets the view-box width.
  public prop ViewBoxWidth float64{ get -> document.ViewBoxWidth }
  /// Gets the view-box height.
  public prop ViewBoxHeight float64{ get -> document.ViewBoxHeight }
  /// Gets the immutable flattened node sequence.
  public prop Nodes IReadOnlyList[VectorNode]{ get -> document.PublicNodes }
  /// Gets the node count.
  public prop NodeCount int32{ get -> document.Nodes.Length }
  /// Gets the contour count.
  public prop ContourCount int32{ get -> document.ContourCount }
  /// Gets the quadratic curve count.
  public prop CurveCount int32{ get -> document.CurveCount }
  /// Gets the paint count.
  public prop PaintCount int32{ get -> document.PaintCount }
  /// Gets the stroke count.
  public prop StrokeCount int32{ get -> document.StrokeCount }
  /// Gets the clip count.
  public prop ClipCount int32{ get -> document.ClipCount }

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

  internal func PlayerMutablePathForNode(index int32) VectorPath {
    let geometry = PathGeometry.For(document.Nodes[index].Path)
    let mutableOwner = VectorPathNormalizedOwner(geometry.QuadraticCount,
      geometry.ContourCount, 0.0, 0.0, document.ViewBoxWidth, document.ViewBoxHeight)
    mutableOwner.Update(geometry.Quadratics, geometry.QuadraticCount,
      geometry.Contours, geometry.ContourCount)
    return VectorPath.CreateMutableNormalized(mutableOwner, 0.0, 0.0,
      document.ViewBoxWidth, document.ViewBoxHeight)
  }

  internal prop HasPlaybackTracks bool{
    get {
      guard let current = animation else { return false }
      return current.Tracks.Length != 0
    }
  }

  internal prop PlaybackTrackCount int32{
    get {
      guard let current = animation else { return 0 }
      return current.Tracks.Length
    }
  }

  internal prop PlaybackPaintCount int32{ get -> motion().Paints.Length }

  internal prop PlaybackStrokeCount int32{ get -> motion().Strokes.Length }

  internal func PlayerKeyframeAt(index int32) VectorAnimationKeyframe -> motion().Keyframes[index]

  internal func PlayerDashValueAt(index int32) float32 -> motion().DashValues[index]

  /// Builds a retained display of this document.
  /// @param fit The fit applied to the document view box. The default is Contain.
  /// @param key The optional retained display key.
  /// @returns The vector display declaration.
  public func Render(fit ShapeFit = ShapeFit.Contain, key string? = nil) Blob ->
    Cell.Mount[VectorAssetRenderInput, VectorAssetDisplayCell](key,
      VectorAssetRenderInput{ Asset: this, Fit: fit })

  internal func BuildStaticTree() Container -> BuildStaticTree(ShapeFit.Contain, nil)

  internal func BuildStaticTree(
    fit ShapeFit,
    handles VectorAssetRenderHandles? = nil
  ) Container {
    let result = Container{
      Width: Percent(100.0),
      Height: Percent(100.0),
      Position: PositionType.Relative,
      AspectRatio: document.ViewBoxWidth / document.ViewBoxHeight,
    }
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
    for index in document.Roots {
      content.Children.Add(BuildNode(index, 0, ShapeFit.Fill, handles))
    }
    result.Children.Add(content)
    return result
  }

  private func BuildNode(
    index int32,
    depth int32,
    fit ShapeFit,
    handles VectorAssetRenderHandles?
  ) Container {
    if depth >= MaxRenderDepth {
      throw InvalidOperationException("Vector asset render depth exceeded")
    }
    let node = document.Nodes[index]
    let clipIndex = document.NodeClipIndices[index]
    let hasClip = clipIndex >= 0
    let handle = if let targetHandles = handles {
      let created = ElementHandle()
      targetHandles.Nodes[index] = created
      created
    } else {
      nil
    }
    let result = Container{
      Key: if let key = node.Key { key } else { "node-" + index.ToString() },
      Handle: handle,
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
    let content = if hasClip {
      Container{
        Width: Percent(100.0),
        Height: Percent(100.0),
        Position: PositionType.Absolute,
        Left: 0.0,
        Top: 0.0,
      }
    } else {
      result
    }
    AddFill(content, index, node, fit, handles)
    AddStroke(content, index, node, fit, handles)
    let firstChild = document.FirstChildren[index]
    if firstChild >= 0 {
      var childIndex = firstChild
      let childEnd = childIndex + document.ChildCounts[index]
      while childIndex < childEnd {
        content.Children.Add(BuildNode(childIndex, depth + 1, fit, handles))
        childIndex++
      }
    }
    if hasClip {
      result.Children.Add(WrapClip(clipIndex, content, fit, 0))
    }
    return result
  }

  private func AddFill(result Container, index int32, node VectorNode,
    fit ShapeFit, handles VectorAssetRenderHandles?) {
      guard let paint = node.Fill else { return }
      if node.Path.CommandCount == 0 { return }
      let handle = if let targetHandles = handles {
        let created = ElementHandle()
        targetHandles.Fills[index] = created
        created
      } else {
        nil
      }
      let shape = Shape{
        Key: "fill-" + index.ToString(),
        Handle: handle,
        Path: node.Path,
        Fit: fit,
        FillRule: node.FillRule,
        Width: Percent(100.0),
        Height: Percent(100.0),
        Position: PositionType.Absolute,
        Left: 0.0,
        Top: 0.0,
        Fill: paint,
      }
      result.Children.Add(shape)
    }

  private func AddStroke(result Container, index int32, node VectorNode,
    fit ShapeFit, handles VectorAssetRenderHandles?) {
      guard let stroke = node.Stroke else { return }
      var visible = stroke.Width > 0.0
      if !visible {
        if let current = animation {
          let source = current.Nodes[index]
          if source.HasStroke {
            let animatedStroke = current.Strokes[int32(source.StrokeIndex)]
            if animatedStroke.HasTrack {
              let track = current.Tracks[int32(animatedStroke.TrackIndex)]
              for frame in int32(track.KeyframeStart) ... int32(track.KeyframeStart + track.KeyframeCount) {
                if current.Keyframes[frame].A > 0.0F {
                  visible = true
                  break
                }
              }
            }
          }
        }
      }
      if node.Path.CommandCount == 0 || !visible {
        return
      }
      let handle = if let targetHandles = handles {
        let created = ElementHandle()
        targetHandles.Strokes[index] = created
        created
      } else {
        nil
      }
      let shape = Shape{
        Key: "stroke-" + index.ToString(),
        Handle: handle,
        Path: node.Path,
        Fit: fit,
        FillRule: node.FillRule,
        Stroke: stroke,
        Width: Percent(100.0),
        Height: Percent(100.0),
        Position: PositionType.Absolute,
        Left: 0.0,
        Top: 0.0,
        StrokeInset: false,
      }
      result.Children.Add(shape)
    }

  private func WrapClip(index int32, content Container, fit ShapeFit,
    depth int32) Container{
      if depth >= MaxRenderDepth {
        throw InvalidOperationException("Vector asset clip depth exceeded")
      }
      if index < 0 || index >= document.ClipRecords.Length {
        throw ArgumentOutOfRangeException("index")
      }
      let clip = document.ClipRecords[index]
      let inner = if clip.ParentIndex >= 0 {
        WrapClip(clip.ParentIndex, content, fit, depth + 1)
      } else {
        content
      }
      let result = Container{
        Width: Percent(100.0),
        Height: Percent(100.0),
        Position: PositionType.Absolute,
        Left: 0.0,
        Top: 0.0,
        ClipPath: clip.Path,
        ClipPathFit: fit,
        ClipPathFillRule: clip.FillRule,
      }
      result.Children.Add(inner)
      return result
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
