package Goo

import System
import System.Collections.Generic
import System.ComponentModel

/// Selects the rule for filling overlapping path regions.
public enum FillRule { NonZero; EvenOdd }

/// Selects the cap style for stroked paths.
public enum StrokeCap { Butt; Round; Square }

/// Selects the join style for stroked paths.
public enum StrokeJoin { Miter; Round; Bevel }

/// Selects whether strokes scale with geometry or remain in window logical pixels.
public enum VectorEffect { None; NonScalingStroke }

/// Displays a vector path or multi-shape Painter callback with Fill and Stroke.
/// Use Fill and Stroke for shape paint. Box background and border properties are disallowed on Shape.
public class Shape : Element {
  private var declarationPath VectorPath
  private var declarationDraw Action[Painter, LayoutSize]?
  private var declarationFill Paint?
  private var declarationStroke Stroke?
  private var hasInlineStroke bool
  private var paintEntries StyleEntries?

  internal override func coreBlob() { }

  internal override func onEntriesMutated() {
    paintEntries = nil
  }

  /// Gets or sets the vector path to display when Draw is not set.
  public prop Path VectorPath {
    get -> declarationPath
    set {
      CheckMutable()
      declarationPath = value
    }
  }

  /// Gets or sets the custom multi-shape Painter callback evaluated in resolved layout coordinates.
  public prop Draw Action[Painter, LayoutSize]? {
    get -> declarationDraw
    set {
      CheckMutable()
      declarationDraw = value
    }
  }

  /// Gets or sets the geometry fit. Cover clips, Fill stretches, and None preserves view-box units.
  public prop Fit ContentFit {
    get -> styleStorage.TryGetLastEntry(StyleField.ShapeFit, out var e) ? ContentFit(int32(e.A)) : ContentFit.Contain
    set {
      CheckMutable()
      if !Enum.IsDefined(value) { throw ArgumentOutOfRangeException("Fit") }
      addEntry(StyleEntry{Field: StyleField.ShapeFit, A: float32(int32(value))})
    }
  }

  /// Gets or sets the optional path fill paint.
  public prop Fill Paint? {
    get -> declarationFill
    set {
      CheckMutable()
      declarationFill = value
      styleStorage.SetShapeFill(value)
      paintEntries = nil
    }
  }

  /// Gets or sets the complete stroke paint and options. Gradient strokes are not supported.
  public prop Stroke Stroke? {
    get -> declarationStroke
    set {
      CheckMutable()
      declarationStroke = value
      hasInlineStroke = true
      paintEntries = nil
    }
  }

  /// Gets or sets the fill rule. The default is NonZero.
  public prop FillRule FillRule {
    get -> styleStorage.TryGetLastEntry(StyleField.ShapeFillRule, out var e) ? FillRule(int32(e.A)) : FillRule.NonZero
    set {
      CheckMutable()
      if !Enum.IsDefined(value) { throw ArgumentOutOfRangeException("FillRule") }
      addEntry(StyleEntry{Field: StyleField.ShapeFillRule, A: float32(int32(value))})
    }
  }

  /// Gets or sets the non-negative finite corner radius in logical pixels.
  public prop CornerRadius float64 {
    get -> styleStorage.GetFloat64(StyleField.ShapeCornerRadius) ?? 0.0
    set {
      CheckMutable()
      if !motionFiniteFloat32(value) || value < 0.0 {
        throw ArgumentOutOfRangeException("CornerRadius")
      }
      addEntry(float64StyleEntry(StyleField.ShapeCornerRadius, value))
    }
  }

  /// Gets or sets the normalized start of the stroked path (0 to 1).
  public prop StrokeStart float64? {
    get -> styleStorage.GetFloat64(StyleField.StrokeStart)
    set {
      CheckMutable()
      if let v = value {
        if !motionFiniteFloat32(v) || v < 0.0 || v > 1.0 { throw ArgumentOutOfRangeException("StrokeStart") }
        styleStorage.PushFloat64(StyleField.StrokeStart, v)
      } else {
        styleStorage.RemoveField(StyleField.StrokeStart)
      }
      onEntriesMutated()
    }
  }

  /// Gets or sets the normalized end of the stroked path (0 to 1).
  public prop StrokeEnd float64? {
    get -> styleStorage.GetFloat64(StyleField.StrokeEnd)
    set {
      CheckMutable()
      if let v = value {
        if !motionFiniteFloat32(v) || v < 0.0 || v > 1.0 { throw ArgumentOutOfRangeException("StrokeEnd") }
        styleStorage.PushFloat64(StyleField.StrokeEnd, v)
      } else {
        styleStorage.RemoveField(StyleField.StrokeEnd)
      }
      onEntriesMutated()
    }
  }

  internal prop StrokeInset bool { get; init; }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BackgroundColor Color? {
    get -> base.BackgroundColor
    set -> throw InvalidOperationException("Shape paint moved to Fill and Stroke")
  }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BackgroundGradient Gradient? {
    get -> base.BackgroundGradient
    set -> throw InvalidOperationException("Shape paint moved to Fill and Stroke")
  }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BackgroundImageSource ImageSourceProvider? {
    get -> base.BackgroundImageSource
    set -> throw InvalidOperationException("Shape paint moved to Fill and Stroke")
  }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BackgroundImageFit ContentFit? {
    get -> base.BackgroundImageFit
    set -> throw InvalidOperationException("Shape paint moved to Fill and Stroke")
  }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BorderWidth Edges? {
    get -> base.BorderWidth
    set -> throw InvalidOperationException("Shape paint moved to Fill and Stroke")
  }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BorderStartWidth Length? {
    get -> base.BorderStartWidth
    set -> throw InvalidOperationException("Shape paint moved to Fill and Stroke")
  }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BorderEndWidth Length? {
    get -> base.BorderEndWidth
    set -> throw InvalidOperationException("Shape paint moved to Fill and Stroke")
  }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BorderColor Edges[Color]? {
    get -> base.BorderColor
    set -> throw InvalidOperationException("Shape paint moved to Fill and Stroke")
  }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BorderStartColor Color? {
    get -> base.BorderStartColor
    set -> throw InvalidOperationException("Shape paint moved to Fill and Stroke")
  }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BorderEndColor Color? {
    get -> base.BorderEndColor
    set -> throw InvalidOperationException("Shape paint moved to Fill and Stroke")
  }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BorderStyle BorderStyle? {
    get -> base.BorderStyle
    set -> throw InvalidOperationException("Shape paint moved to Fill and Stroke")
  }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BorderRadius Length? {
    get -> base.BorderRadius
    set -> throw InvalidOperationException("Shape paint moved to Fill and Stroke")
  }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BorderTopLeftRadius Length? {
    get -> base.BorderTopLeftRadius
    set -> throw InvalidOperationException("Shape paint moved to Fill and Stroke")
  }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BorderTopRightRadius Length? {
    get -> base.BorderTopRightRadius
    set -> throw InvalidOperationException("Shape paint moved to Fill and Stroke")
  }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BorderBottomLeftRadius Length? {
    get -> base.BorderBottomLeftRadius
    set -> throw InvalidOperationException("Shape paint moved to Fill and Stroke")
  }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BorderBottomRightRadius Length? {
    get -> base.BorderBottomRightRadius
    set -> throw InvalidOperationException("Shape paint moved to Fill and Stroke")
  }

  internal func PaintEntries() StyleEntries? {
    if let cached = paintEntries { return cached }
    let source = FilterPaintEntries(Entries())
    if !hasInlineStroke { return source }
    let result = StyleEntries{}
    if let entries = source { result.AddRange(entries) }
    if let stroke = declarationStroke {
      let isCurrent = stroke.Paint.IsCurrentColor
      let hasGrad = stroke.Paint.Gradient != nil
      let strokeColor = isCurrent ? Color.Transparent : stroke.Paint.Color
      result.Add(StyleEntry{Field: StyleField.ShapeStrokeWidth, A: float32(stroke.Width), B: float32(int32(LengthUnit.Px))})
      result.Add(StyleEntry{Field: StyleField.ShapeStrokeColor, A: strokeColor.R01, B: strokeColor.G01, C: strokeColor.B01, D: strokeColor.A01})
      result.Add(float64StyleEntry(StyleField.MiterLimit, stroke.MiterLimit))
      result.Add(StyleEntry{Field: StyleField.DashIntervals, Payload: stroke.InternalDashes})
      result.Add(float64StyleEntry(StyleField.DashOffset, stroke.DashOffset))
      let bits = int32(stroke.Cap)
        | (int32(stroke.Join) << 2)
        | (int32(stroke.VectorEffect) << 4)
        | (isCurrent ? 32 : 0)
        | (hasGrad ? 64 : 0)
      result.Add(StyleEntry{Field: StyleField.ShapeStrokeMeta, A: float32(bits), B: isCurrent ? stroke.Paint.Color.A01 : 1.0F, C: 1.0F})
    } else {
      result.Add(StyleEntry{Field: StyleField.ShapeStrokeWidth, A: 0.0F, B: float32(int32(LengthUnit.Px))})
      result.Add(StyleEntry{Field: StyleField.ShapeStrokeColor})
      result.Add(float64StyleEntry(StyleField.MiterLimit, 4.0))
      result.Add(StyleEntry{Field: StyleField.DashIntervals, Payload: nil})
      result.Add(float64StyleEntry(StyleField.DashOffset, 0.0))
      result.Add(StyleEntry{Field: StyleField.ShapeStrokeMeta, A: 0.0F, B: 1.0F, C: 1.0F})
    }
    paintEntries = result
    return result
  }

  internal func FilterPaintEntries(source StyleEntries?) StyleEntries? {
    guard let entries = source else { return nil }
    var cursor = entries.Cursor()
    while cursor.MoveNext() {
      let field = cursor.Current.Field
      if field is StyleField.BackgroundColor or StyleField.BackgroundGradient
        or StyleField.BackgroundImageSource
        or StyleField.BorderLeftWidth or StyleField.BorderTopWidth
        or StyleField.BorderRightWidth or StyleField.BorderBottomWidth
        or StyleField.BorderLeftColor or StyleField.BorderTopColor
        or StyleField.BorderRightColor or StyleField.BorderBottomColor
        or StyleField.BorderStartWidth or StyleField.BorderEndWidth
        or StyleField.BorderStartColor or StyleField.BorderEndColor {
        throw InvalidOperationException("Shape paint moved to Fill and Stroke")
      }
    }
    return source
  }

  /// Creates an empty shape with default paint options.
  public init() : base(BlobKind.Shape) {
    declarationPath = VectorPath.Empty
    StrokeInset = true
  }

  /// Creates a shape rendered by a custom Painter callback in resolved layout coordinates.
  public init(draw Action[Painter, LayoutSize]) : base(BlobKind.Shape) {
    if draw == nil { throw ArgumentNullException("draw") }
    declarationPath = VectorPath.Empty
    declarationDraw = draw
    StrokeInset = true
  }

  /// Creates a shape displaying a VectorPath with optional Fill and Stroke.
  public init(path VectorPath, fill Paint? = nil, stroke Stroke? = nil) : base(BlobKind.Shape) {
    declarationPath = path
    StrokeInset = true
    if fill != nil { Fill = fill }
    if stroke != nil { Stroke = stroke }
  }

  shared {
    /// Creates a circle shape preset.
    public func Circle() Shape -> Shape(VectorPath.Circle())

    /// Creates an annular ring shape preset with thicknessRatio from (0, 1).
    public func Ring(thicknessRatio float64 = 0.25) Shape {
      if !Double.IsFinite(thicknessRatio) || thicknessRatio <= 0.0 || thicknessRatio >= 1.0 {
        throw ArgumentOutOfRangeException("thicknessRatio")
      }
      let cmds = List[VectorPathCommand]()
      VectorPath.appendEllipseCommands(cmds, 0.5, 0.5, 0.5, 0.5)
      let inner = 0.5 * (1.0 - thicknessRatio)
      VectorPath.appendEllipseCcwCommands(cmds, 0.5, 0.5, inner, inner)
      return Shape(VectorPath.Create(cmds.ToArray(), 0.0, 0.0, 1.0, 1.0))
    }

    /// Creates an open arc shape preset in degrees (0 is +X, positive sweeps clockwise).
    public func Arc(startAngle float64, sweepAngle float64) Shape {
      if !Double.IsFinite(startAngle) || !Double.IsFinite(sweepAngle) {
        throw ArgumentOutOfRangeException("startAngle")
      }
      let cmds = List[VectorPathCommand]()
      VectorPath.appendArcCommands(cmds, 0.5, 0.5, 0.5, startAngle, sweepAngle, false)
      return Shape(VectorPath.Create(cmds.ToArray(), 0.0, 0.0, 1.0, 1.0))
    }

    /// Creates a closed pie wedge shape preset in degrees (0 is +X, positive sweeps clockwise).
    public func Pie(startAngle float64, sweepAngle float64) Shape {
      if !Double.IsFinite(startAngle) || !Double.IsFinite(sweepAngle) {
        throw ArgumentOutOfRangeException("startAngle")
      }
      let cmds = List[VectorPathCommand]()
      VectorPath.appendArcCommands(cmds, 0.5, 0.5, 0.5, startAngle, sweepAngle, true)
      return Shape(VectorPath.Create(cmds.ToArray(), 0.0, 0.0, 1.0, 1.0))
    }

    /// Creates a pill/capsule shape preset that adapts to its layout box.
    public func Capsule() Shape {
      let s = Shape(VectorPath.Rect(1.0, 1.0, 0.5))
      s.Fit = ContentFit.Fill
      return s
    }

    /// Creates a rectangle shape preset with optional corner radius in logical pixels.
    public func Rect(cornerRadius float64 = 0.0) Shape {
      let s = Shape(VectorPath.Rect(1.0, 1.0, 0.0))
      s.Fit = ContentFit.Fill
      if cornerRadius > 0.0 { s.CornerRadius = cornerRadius }
      return s
    }

    /// Creates an upward-pointing equilateral triangle shape preset.
    public func Triangle() Shape -> Shape(VectorPath.Polygon(3, -90.0))

    /// Creates a regular polygon shape preset.
    public func Polygon(sides int32, rotationDegrees float64 = -90.0) Shape ->
      Shape(VectorPath.Polygon(sides, rotationDegrees))

    /// Creates a star shape preset.
    public func Star(points int32, innerRatio float64 = 0.5, rotationDegrees float64 = -90.0) Shape ->
      Shape(VectorPath.Star(points, innerRatio, rotationDegrees))

    /// Creates a right-pointing arrow shape preset.
    public func Arrow(headRatio float64 = 0.3) Shape {
      if !Double.IsFinite(headRatio) || headRatio <= 0.0 || headRatio >= 1.0 {
        throw ArgumentOutOfRangeException("headRatio")
      }
      let shaftEnd = 1.0 - headRatio
      let cmds = []VectorPathCommand{
        VectorPathCommand{ Kind: VectorPathCommandKind.MoveTo, X1: 0.0, Y1: 0.5 },
        VectorPathCommand{ Kind: VectorPathCommandKind.LineTo, X1: 1.0, Y1: 0.5 },
        VectorPathCommand{ Kind: VectorPathCommandKind.MoveTo, X1: shaftEnd, Y1: 0.5 - headRatio * 0.7 },
        VectorPathCommand{ Kind: VectorPathCommandKind.LineTo, X1: 1.0, Y1: 0.5 },
        VectorPathCommand{ Kind: VectorPathCommandKind.LineTo, X1: shaftEnd, Y1: 0.5 + headRatio * 0.7 },
      }
      return Shape(VectorPath.Create(cmds, 0.0, 0.0, 1.0, 1.0))
    }

    /// Creates a line segment shape preset.
    public func Line(from Point, to Point) Shape -> Shape(VectorPath.Line(from.X, from.Y, to.X, to.Y))

    /// Creates a shape parsed from SVG path data.
    public func FromPath(svgPath string) Shape -> Shape(VectorPath.Parse(svgPath))

    /// Creates a shape parsed from SVG path data in an origin-anchored view box.
    public func FromPath(svgPath string, viewBoxWidth float64, viewBoxHeight float64) Shape ->
      Shape(VectorPath.Parse(svgPath, viewBoxWidth, viewBoxHeight))
  }
}
