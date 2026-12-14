package Goo

import System
import System.Collections.Generic
import System.Text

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

  public override prop Stops IReadOnlyList[GradientStop] { get -> stopView }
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
  internal var Fit ContentFit
  internal var Playing bool = true
  internal var Player VectorAnimationPlayer?
  private var textNodes ([]Node?)?

  internal func DisposePlayer() {
    if let player = Player {
      Player = nil
      player.Dispose()
    }
  }

  internal func DisposeTextNodes() {
    if let nodes = textNodes {
      textNodes = nil
      for i in 0 ... nodes.Length {
        if let tn = nodes[i] {
          TextLayouts.Dispose(tn)
          tn.ReleaseSceneIdentity()
        }
      }
    }
  }

  internal func EnsureTextNode(nodeIndex int32, nodeCount int32, text VectorText, inheritedColor Color) Node {
    var nodes = textNodes
    if nodes == nil || nodes.Length != nodeCount {
      DisposeTextNodes()
      nodes = [nodeCount]Node?
      textNodes = nodes
    }
    let resolvedColor = if let fill = text.Fill {
      if !fill.IsCurrentColor { fill.Color }
      else { inheritedColor.WithAlphaByte(uint8((int32(inheritedColor.A) * int32(fill.Color.A) + 127) / 255)) }
    } else {
      Color.Transparent
    }
    if let existing = nodes[nodeIndex] {
      if !existing.Color.ContentEquals(resolvedColor) {
        existing.Color = resolvedColor
        existing.BumpScenePaintVersion()
      }
      return existing
    }
    let created = Node{ Kind: NodeKind.Text }
    created.SvgTextLayout = true
    created.SvgAlphabeticBaseline = text.Baseline == VectorTextBaseline.Alphabetic
    created.TextScaleFactor = 1.0F
    created.TextWrap = TextWrap.NoWrap
    created.FontSize = NodeLength{ Unit: LengthUnit.Px, Value: float32(text.FontSize) }
    created.FontWeight = text.FontWeight
    created.FontStyle = text.FontStyle
    created.TextDecoration = text.Decoration
    created.FontFamily = text.FontFamily ?? ""
    created.LetterSpacing = NodeLength{ Unit: LengthUnit.Px, Value: float32(text.LetterSpacing) }
    created.Color = resolvedColor
    if text.StrokeWidth > 0.0 && text.StrokeColor.A > 0.0F {
      created.TextStrokeWidth = Length.Px(text.StrokeWidth)
      created.TextStrokeColor = text.StrokeColor
    }
    if let spans = text.Spans {
      let sb = StringBuilder()
      let ranges = List[TextStyleRange](spans.Length)
      for i in 0 ... spans.Length {
        let s = spans[i]
        let start = sb.Length
        sb.Append(s.Content)
        let len = sb.Length - start
        if len > 0 {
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
          ranges.Add(TextStyleRange(TextRange(start, len), spanStyle))
        }
      }
      created.Content = sb.ToString()
      let _ = PassiveTextPresentations.Apply(created, created.Content, ranges.ToArray())
    } else {
      created.Content = text.Content
    }
    let measured = TextLayouts.For(created, -1.0F, measuring: true)
    let dx = switch text.Anchor {
      case VectorTextAnchor.Middle: -measured.Width * 0.5F
      case VectorTextAnchor.End: -measured.Width
      case _: 0.0F
    }
    let dy = text.Baseline == VectorTextBaseline.Central ? -measured.Height * 0.5F : 0.0F
    created.Rect = Rect{
      X: float32(text.X) + dx,
      Y: float32(text.Y) + dy,
      W: measured.Width,
      H: measured.Height,
    }
    nodes[nodeIndex] = created
    return created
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

    internal func Get(n Node) NodeVectorState? -> n.HasVectorState ? n.RareStyle?.Vector : nil

    internal func Dispose(n Node) {
      if let rare = n.RareStyle {
        if let state = rare.Vector {
          state.DisposePlayer()
          state.DisposeTextNodes()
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

internal class VectorAsset {
  private let document VectorAssetDocument
  private let animation VectorAssetAnimation?

  internal init(viewBoxX float64, viewBoxY float64, viewBoxWidth float64,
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

  internal prop Document VectorAssetDocument { get -> document }
  internal prop ViewBoxX float64 { get -> document.ViewBoxX }
  internal prop ViewBoxY float64 { get -> document.ViewBoxY }
  internal prop ViewBoxWidth float64 { get -> document.ViewBoxWidth }
  internal prop ViewBoxHeight float64 { get -> document.ViewBoxHeight }
  internal prop Nodes IReadOnlyList[VectorNode] { get -> document.PublicNodes }
  internal prop NodeCount int32 { get -> document.Nodes.Length }
  internal prop ContourCount int32 { get -> document.ContourCount }
  internal prop CurveCount int32 { get -> document.CurveCount }
  internal prop PaintCount int32 { get -> document.PaintCount }
  internal prop StrokeCount int32 { get -> document.StrokeCount }
  internal prop ClipCount int32 { get -> document.ClipCount }

  internal func NodeAt(index int32) VectorNode {
    if index < 0 || index >= document.Nodes.Length {
      throw ArgumentOutOfRangeException("index")
    }
    return document.Nodes[index]
  }

  internal func PathForNode(index int32) VectorPath -> NodeAt(index).Path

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

  internal func IsStrokeVisible(index int32, stroke Stroke?) bool {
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

  private func motion() VectorAssetAnimation {
    guard let current = animation else {
      throw InvalidOperationException("Authored vector assets have no playback data")
    }
    return current
  }
}
