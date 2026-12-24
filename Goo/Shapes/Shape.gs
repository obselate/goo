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

/// Selects whether strokes follow the element's transforms or keep their width in window logical pixels.
public enum VectorEffect { None; NonScalingStroke }

/// Displays a vector path or multi-shape Painter callback with Fill and Stroke.
/// Use Fill and Stroke for shape paint. Box background and border properties are disallowed on Shape.
public class Shape : Element {
  private var path VectorPath
  private var draw Action[Painter, LayoutSize]?
  private var fill Paint?
  private var stroke Stroke?
  private var hasInlineStroke bool
  private var paintEntries StyleEntries?

  internal override func coreBlob() { }
  internal override func onEntriesMutated() -> paintEntries = nil

  private func setMut[T](ref f T, v T) {
    CheckMutable()
    f = v
  }

  /// Gets or sets the vector path to display when Draw is not set.
  public prop Path VectorPath { get -> path; set -> setMut(&path, value) }

  /// Gets or sets the custom multi-shape Painter callback evaluated in resolved layout coordinates.
  public prop Draw Action[Painter, LayoutSize]? { get -> draw; set -> setMut(&draw, value) }

  /// Gets or sets the geometry fit. Cover clips, Fill stretches, and None preserves view-box units.
  public prop Fit ContentFit {
    get -> styleStorage.TryGetLastEntry(StyleField.ShapeFit, out var e)
      ? ContentFit(int32(e.A)) : ContentFit.Contain
    set -> setEnum(StyleField.ShapeFit, int32(value), Enum.IsDefined(value), "Fit")
  }

  /// Gets or sets the optional path fill paint.
  public prop Fill Paint? {
    get -> fill
    set {
      setMut(&fill, value)
      styleStorage.SetShapeFill(value)
      paintEntries = nil
    }
  }

  /// Gets or sets the complete stroke paint and options. Gradient strokes are not supported.
  public prop Stroke Stroke? {
    get -> stroke
    set {
      setMut(&stroke, value)
      hasInlineStroke = true
      paintEntries = nil
    }
  }

  /// Gets or sets the fill rule. The default is NonZero.
  public prop FillRule FillRule {
    get -> styleStorage.TryGetLastEntry(StyleField.ShapeFillRule, out var e)
      ? FillRule(int32(e.A)) : FillRule.NonZero
    set -> setEnum(StyleField.ShapeFillRule, int32(value), Enum.IsDefined(value), "FillRule")
  }

  /// Gets or sets the non-negative finite corner radius in logical pixels.
  /// It rounds corners between straight lines. Corners next to a curve stay as they are.
  public prop CornerRadius float64 {
    get -> styleStorage.GetFloat64(StyleField.ShapeCornerRadius) ?? 0.0
    set {
      CheckMutable()
      if !motionFiniteFloat32(value) || value < 0.0 { throw ArgumentOutOfRangeException("CornerRadius") }
      addEntry(float64StyleEntry(StyleField.ShapeCornerRadius, value))
    }
  }

  /// Gets or sets the normalized start of the stroked path (0 to 1).
  public prop StrokeStart float64? {
    get -> styleStorage.GetFloat64(StyleField.StrokeStart)
    set -> setTrim(StyleField.StrokeStart, value, "StrokeStart")
  }

  /// Gets or sets the normalized end of the stroked path (0 to 1).
  public prop StrokeEnd float64? {
    get -> styleStorage.GetFloat64(StyleField.StrokeEnd)
    set -> setTrim(StyleField.StrokeEnd, value, "StrokeEnd")
  }

  internal prop StrokeInset bool { get; init }

  private func setEnum(field StyleField, raw int32, valid bool, name string) {
    CheckMutable()
    if !valid { throw ArgumentOutOfRangeException(name) }
    addEntry(StyleEntry{Field: field, A: float32(raw)})
  }

  private func setTrim(field StyleField, value float64?, name string) {
    CheckMutable()
    if let v = value {
      if !motionFiniteFloat32(v) || v < 0.0 || v > 1.0 { throw ArgumentOutOfRangeException(name) }
      styleStorage.PushFloat64(field, v)
    } else { styleStorage.RemoveField(field) }
    onEntriesMutated()
  }

  private func no() InvalidOperationException ->
    InvalidOperationException("Shape paint moved to Fill and Stroke")

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BackgroundColor Color? { get -> base.BackgroundColor; set -> throw no() }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BackgroundGradient Gradient? { get -> base.BackgroundGradient; set -> throw no() }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BackgroundImageSource ImageSource? {
    get -> base.BackgroundImageSource; set -> throw no()
  }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BackgroundImageFit ContentFit? { get -> base.BackgroundImageFit; set -> throw no() }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BorderWidth Edges? { get -> base.BorderWidth; set -> throw no() }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BorderStartWidth Length? { get -> base.BorderStartWidth; set -> throw no() }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BorderEndWidth Length? { get -> base.BorderEndWidth; set -> throw no() }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BorderColor Edges[Color]? { get -> base.BorderColor; set -> throw no() }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BorderStartColor Color? { get -> base.BorderStartColor; set -> throw no() }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BorderEndColor Color? { get -> base.BorderEndColor; set -> throw no() }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BorderStyle BorderStyle? { get -> base.BorderStyle; set -> throw no() }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BorderRadius Length? { get -> base.BorderRadius; set -> throw no() }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BorderTopLeftRadius Length? { get -> base.BorderTopLeftRadius; set -> throw no() }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BorderTopRightRadius Length? { get -> base.BorderTopRightRadius; set -> throw no() }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BorderBottomLeftRadius Length? {
    get -> base.BorderBottomLeftRadius; set -> throw no()
  }

  /// Obsolete. Use Fill and Stroke instead.
  @Obsolete("Shape paint moved to Fill and Stroke.", true)
  @EditorBrowsable(EditorBrowsableState.Never)
  public override prop BorderBottomRightRadius Length? {
    get -> base.BorderBottomRightRadius; set -> throw no()
  }

  internal func PaintEntries() StyleEntries? {
    if let cached = paintEntries { return cached }
    let source = FilterPaintEntries(Entries())
    if !hasInlineStroke { return source }
    let r = StyleEntries{}
    if let entries = source { r.AddRange(entries) }
    let s = stroke
    let cur = s?.Paint.IsCurrentColor ?? false
    let c = if let st = s && !cur { st.Paint.Color } else { Color.Transparent }
    let bits = if let st = s {
      int32(st.Cap) | (int32(st.Join) << 2) | (int32(st.VectorEffect) << 4)
        | (cur ? 32 : 0) | (st.Paint.Gradient != nil ? 64 : 0)
    } else { 0 }
    r.Add(StyleEntry{Field: StyleField.ShapeStrokeWidth, A: float32(s?.Width ?? 0.0),
      B: float32(int32(LengthUnit.Px))})
    r.Add(StyleEntry{Field: StyleField.ShapeStrokeColor, A: c.R01, B: c.G01, C: c.B01, D: c.A01})
    r.Add(float64StyleEntry(StyleField.MiterLimit, s?.MiterLimit ?? 4.0))
    r.Add(StyleEntry{Field: StyleField.DashIntervals, Payload: s?.InternalDashes})
    r.Add(float64StyleEntry(StyleField.DashOffset, s?.DashOffset ?? 0.0))
    r.Add(StyleEntry{Field: StyleField.ShapeStrokeMeta, A: float32(bits),
      B: cur ? s!!.Paint.Color.A01 : 1.0F, C: 1.0F})
    paintEntries = r
    return r
  }

  internal func FilterPaintEntries(source StyleEntries?) StyleEntries? {
    guard let entries = source else { return nil }
    var cursor = entries.Cursor()
    while cursor.MoveNext() {
      if cursor.Current.Field is StyleField.BackgroundColor or StyleField.BackgroundGradient
        or StyleField.BackgroundImageSource or StyleField.BorderLeftWidth or StyleField.BorderTopWidth
        or StyleField.BorderRightWidth or StyleField.BorderBottomWidth or StyleField.BorderLeftColor
        or StyleField.BorderTopColor or StyleField.BorderRightColor or StyleField.BorderBottomColor
        or StyleField.BorderStartWidth or StyleField.BorderEndWidth or StyleField.BorderStartColor
        or StyleField.BorderEndColor { throw no() }
    }
    return source
  }

  /// Creates an empty shape with default paint options.
  public convenience init() { init(VectorPath.Empty) }

  /// Creates a shape rendered by a custom Painter callback in resolved layout coordinates.
  public init(draw Action[Painter, LayoutSize]) : base(BlobKind.Shape) {
    if draw == nil { throw ArgumentNullException("draw") }
    this.draw = draw
    StrokeInset = true
  }

  /// Creates a shape displaying a VectorPath with optional Fill and Stroke.
  public init(path VectorPath, fill Paint? = nil, stroke Stroke? = nil) : base(BlobKind.Shape) {
    this.path = path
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
      let inner = 0.5 * (1.0 - thicknessRatio)
      return Shape(VectorPath.build(1.0, 1.0, cmds -> {
        VectorPath.appendEllipseCommands(cmds, 0.5, 0.5, 0.5, 0.5)
        VectorPath.appendEllipseCommands(cmds, 0.5, 0.5, inner, inner, false)
      }))
    }

    /// Creates an open arc shape preset in degrees (0 is +X, positive sweeps clockwise).
    public func Arc(startAngle float64, sweepAngle float64) Shape -> makeArc(startAngle, sweepAngle, false)

    /// Creates a closed pie wedge shape preset in degrees (0 is +X, positive sweeps clockwise).
    public func Pie(startAngle float64, sweepAngle float64) Shape -> makeArc(startAngle, sweepAngle, true)

    private func makeArc(startAngle float64, sweepAngle float64, asPie bool) Shape {
      if !Double.IsFinite(startAngle) || !Double.IsFinite(sweepAngle) {
        throw ArgumentOutOfRangeException("startAngle")
      }
      return Shape(VectorPath.build(1.0, 1.0,
        cmds -> VectorPath.appendArcCommands(cmds, 0.5, 0.5, 0.5, startAngle, sweepAngle, asPie)))
    }

    /// Creates a pill/capsule shape preset that adapts to its layout box.
    public func Capsule() Shape -> fillShape(VectorPath.Rect(1.0, 1.0, 0.0), float64(Single.MaxValue))

    /// Creates a rectangle shape preset with optional corner radius in logical pixels.
    public func Rect(cornerRadius float64 = 0.0) Shape ->
      fillShape(VectorPath.Rect(1.0, 1.0, 0.0), cornerRadius)

    private func fillShape(path VectorPath, radius float64) Shape {
      let s = Shape(path)
      s.Fit = ContentFit.Fill
      if radius > 0.0 { s.CornerRadius = radius }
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
      let shaft = 1.0 - headRatio
      return Shape(VectorPath.Create([]VectorPathCommand{
        vpM(0.0, 0.5), vpL(1.0, 0.5),
        vpM(shaft, 0.5 - headRatio * 0.7), vpL(1.0, 0.5), vpL(shaft, 0.5 + headRatio * 0.7),
      }, 0.0, 0.0, 1.0, 1.0))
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
