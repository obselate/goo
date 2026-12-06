package Goo

import System

/// Selects how path geometry maps into the padded layout bounds.
/// Contain is the centered aspect-preserving default.
public enum ShapeFit { Contain; Cover; Fill; None }

/// Selects the rule for filling overlapping path regions.
public enum FillRule { NonZero; EvenOdd }

/// Selects the cap style for stroked paths.
public enum StrokeCap { Butt; Round; Square }

/// Selects the join style for stroked paths.
public enum StrokeJoin { Miter; Round; Bevel }

/// Selects whether strokes scale with geometry or remain in window logical pixels.
public enum VectorEffect { None; NonScalingStroke }

/// Displays a vector path with fill and one uniform stroke.
/// Use Fill and Stroke for path paint. Legacy paint always throws:
/// "Shape paint moved to Fill and Stroke".
public class Shape : Blob {
  private var declarationPath VectorPath
  private var declarationFill VectorPaint?
  private var declarationStroke VectorStroke?
  private var hasInlineStroke bool
  private var paintEntries StyleEntries?

  internal override func coreBlob() {
  }

  internal override func onEntriesMutated() {
    paintEntries = nil
  }

  /// Gets or sets the vector path to display.
  /// Reuse one path and position instances with Transform to share encoded geometry.
  public prop Path VectorPath {
    get -> declarationPath
    set {
      CheckMutable()
      declarationPath = value
    }
  }
  /// Gets or sets the geometry fit. Cover clips, Fill stretches, and None preserves view-box units.
  public prop Fit ShapeFit {
    get -> ShapeFit(tryGetLastEnumOrdinal(StyleField.ShapeFit, int32(ShapeFit.Contain)))
    set {
      CheckMutable()
      if !Enum.IsDefined(value) { throw ArgumentOutOfRangeException("Fit") }
      ShapeFit = value
    }
  }
  /// Gets or sets the optional path fill. A gradient takes priority over UseCurrentColor.
  public prop Fill VectorPaint? {
    get -> declarationFill
    set {
      CheckMutable()
      declarationFill = value
      ShapeFill = value
      paintEntries = nil
    }
  }
  /// Gets or sets the complete stroke paint and options. Gradient strokes are not supported.
  public prop Stroke VectorStroke? {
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
    get -> FillRule(tryGetLastEnumOrdinal(StyleField.ShapeFillRule, int32(FillRule.NonZero)))
    set {
      CheckMutable()
      if !Enum.IsDefined(value) { throw ArgumentOutOfRangeException("FillRule") }
      ShapeFillRule = value
    }
  }
  /// Uses the inherited Color for solid fill when true. The default is false.
  /// A gradient Fill and the Stroke paint are unchanged.
  public prop UseCurrentColor bool {
    get -> tryGetLastEnumOrdinal(StyleField.ShapeUseCurrentColor, 0) != 0
    set {
      CheckMutable()
      ShapeUseCurrentColor = value
    }
  }
  /// Gets or sets the non-negative finite corner radius in logical pixels.
  /// Select TransitionProperty.ShapeCornerRadius to interpolate changes.
  public prop CornerRadius float64 {
    get -> tryGetLastFloat64(StyleField.ShapeCornerRadius, 0.0)
    set {
      CheckMutable()
      if !motionFiniteFloat32(value) || value < 0.0 {
        throw ArgumentOutOfRangeException("CornerRadius")
      }
      pushFloat64(StyleField.ShapeCornerRadius, value)
    }
  }

  internal prop StrokeInset bool{ get; init; }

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
      result.Add(StyleEntry{Field: StyleField.ShapeStrokeColor, A: strokeColor.R, B: strokeColor.G, C: strokeColor.B, D: strokeColor.A})
      result.Add(float64StyleEntry(StyleField.MiterLimit, stroke.MiterLimit))
      result.Add(StyleEntry{Field: StyleField.DashIntervals, Payload: stroke.Dashes})
      result.Add(float64StyleEntry(StyleField.DashOffset, stroke.Dashes?.Offset ?? 0.0))
      let bits = int32(stroke.Cap)
        | (int32(stroke.Join) << 2)
        | (int32(stroke.VectorEffect) << 4)
        | (isCurrent ? 32 : 0)
        | (hasGrad ? 64 : 0)
      result.Add(StyleEntry{Field: StyleField.ShapeStrokeMeta, A: float32(bits), B: isCurrent ? stroke.Paint.Color.A : 1.0F, C: 1.0F})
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

  /// Creates a shape with default paint options.
  public init() : base(BlobKind.Shape) {
    Path = VectorPath.Empty
    StrokeInset = true
  }
}
