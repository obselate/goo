package Goo

internal class ShapeGeometryFixtures {
  func ShapePaintUsesOnlyFillAndStroke() bool {
    let blue = Color.Rgb(0, 0, 255)
    let red = Color.Rgb(255, 0, 0)
    let gradient = LinearGradient(red, blue)
    let dashes = DashPattern([]float64{2.0, 3.0}, 1.0)
    let stroke = VectorStroke(3.0, blue){
      .Cap: StrokeCap.Round, .Join: StrokeJoin.Bevel, .MiterLimit: 2.0, .Dashes: dashes,
      .VectorEffect: VectorEffect.NonScalingStroke}
    let stateStyle = Style{Opacity: 0.5}
    let resolver = Resolver{}
    let reconciler = Reconciler{Res: resolver}
    let node = reconciler.Mount(Shape{
      Fill: VectorPaint(gradient), Stroke: stroke,
      HoverStyle: stateStyle, ActiveStyle: stateStyle, FocusStyle: stateStyle, DisabledStyle: stateStyle,
      StrokeStart: 0.25, StrokeEnd: 0.75,
    })
    if node.ShapeFillGradient != gradient || node.ShapeFillColor.A != 0.0F
      || node.BackgroundGradient != nil || node.BackgroundColor.A != 0.0F
      || node.ShapeStrokeWidth.Px != 3.0F || !node.ShapeStrokeColor.Equals(blue)
      || node.BorderLeftWidth.Unit != LengthUnit.Unset || node.BorderLeftColor.A != 0.0F
      || node.ShapeStrokeCap != StrokeCap.Round || node.ShapeStrokeJoin != StrokeJoin.Bevel
      || node.MiterLimit != 2.0 || node.Dashes != dashes
      || node.ShapeVectorEffect != VectorEffect.NonScalingStroke
      || node.StrokeStart != 0.25 || node.StrokeEnd != 0.75 { return false }
    for state in 0 ... 4 {
      node.Hovered = state == 0
      node.Pressed = state == 1
      node.Focused = state == 2
      node.FocusVisible = state == 2
      node.Disabled = state == 3
      resolver.Invalidate(node, false)
      resolver.Flush()
      if node.ShapeFillGradient != gradient || node.ShapeStrokeWidth.Px != 3.0F
        || !node.ShapeStrokeColor.Equals(blue) || node.Opacity != 0.5
        || node.BorderLeftWidth.Unit != LengthUnit.Unset || node.BorderLeftColor.A != 0.0F { return false }
    }
    reconciler.Diff(node, Shape{Fill: VectorPaint(red)})
    if !node.ShapeFillColor.Equals(red) || node.ShapeFillGradient != nil
      || node.ShapeStrokeWidth.Px != 0.0F || node.ShapeStrokeColor.A != 0.0F
      || node.BackgroundColor.A != 0.0F || node.BorderLeftWidth.Unit != LengthUnit.Unset { return false }
    reconciler.Diff(node, Shape{})
    return node.ShapeFillColor.A == 0.0F && node.ShapeFillGradient == nil
      && node.ShapeStrokeWidth.Unit == LengthUnit.Unset
      && node.BackgroundColor.A == 0.0F && node.BorderLeftWidth.Unit == LengthUnit.Unset
  }

  func ShapeFillTransitionInterpolatesWithoutAllocationOrEntryGrowth() bool {
    let resolver = Resolver{}
    let reconciler = Reconciler{Res: resolver}
    let transitionProps = []TransitionProperty{TransitionProperty.BackgroundColor}
    let start = Color.Rgb(0, 0, 0)
    let target = Color.Rgb(200, 100, 50)
    let node = reconciler.Mount(Shape{
      Fill: VectorPaint(start),
      TransitionMs: 1000,
      TransitionEasing: Easing.Linear,
      TransitionProperties: transitionProps,
    })
    try {
      let baseCount = node.BaseStyle?.Count ?? 0
      reconciler.Diff(node, Shape{
        Fill: VectorPaint(target),
        TransitionMs: 1000,
        TransitionEasing: Easing.Linear,
        TransitionProperties: transitionProps,
      })
      resolver.Advance(0.1)
      var allocated int64
      let noGc = GC.TryStartNoGCRegion(4194304L)
      try {
        let before = GC.GetAllocatedBytesForCurrentThread()
        for _ in 0 ... 4 { resolver.Advance(0.1) }
        allocated = GC.GetAllocatedBytesForCurrentThread() - before
      } finally {
        if noGc { GC.EndNoGCRegion() }
      }
      if allocated != 0 || (node.BaseStyle?.Count ?? 0) != baseCount { return false }
      let mid = node.ShapeFillColor
      if Math.Abs(float64(mid.R) - 100.0 / 255.0) > 0.01
        || Math.Abs(float64(mid.G) - 50.0 / 255.0) > 0.01
        || Math.Abs(float64(mid.B) - 25.0 / 255.0) > 0.01 { return false }
      resolver.Advance(0.5)
      return node.ShapeFillColor.Equals(target) && (node.BaseStyle?.Count ?? 0) == baseCount
    } finally {
      NodeLifecycle.DisposeTree(node)
    }
  }

  func ShapeRejectsLegacyPaintAndGradientStroke() bool {
    let gradient = LinearGradient(Color.White, Color.Transparent)
    let hover = Style{BackgroundColor: Color.White}
    for paint in 0 ... 3 {
      for legacy in []Shape{
        Shape{BackgroundColor: Color.White}, Shape{BackgroundGradient: gradient},
        Shape{BorderWidth: 2}, Shape{BorderColor: Color.White},
        Shape{HoverStyle: hover}, Shape{ActiveStyle: hover},
        Shape{FocusStyle: hover}, Shape{DisabledStyle: hover},
      } {
        if paint == 1 { legacy.Fill = VectorPaint(Color.White) }
        if paint == 2 { legacy.Stroke = VectorStroke(1, Color.White) }
        var rejected = false
        try { Reconciler{Res: Resolver{}}.Mount(legacy) }
        catch (error InvalidOperationException) {
          rejected = error.Message == "Shape paint moved to Fill and Stroke"
        }
        if !rejected { return false }
      }
    }
    try {
      Reconciler{Res: Resolver{}}.Mount(Shape{Stroke: VectorStroke(2, VectorPaint(gradient))})
    } catch (_ NotSupportedException) { return true }
    return false
  }

  func VectorAssetRenderFitsDocumentViewBox() bool {
    let path = PathBuilder(5.0, 10.0, 100.0, 50.0).Rectangle(5.0, 10.0, 100.0, 50.0).Build()
    let asset = VectorAsset(5.0, 10.0, 100.0, 50.0,
      []VectorNode{VectorNode(path, VectorNodeStyle{Fill: VectorPaint(Color.White)})})
    for fit in []ShapeFit{ShapeFit.Contain, ShapeFit.Cover, ShapeFit.Fill, ShapeFit.None} {
      let node = Reconciler{Res: Resolver{}}.Mount(Vector{Source: asset, Fit: fit, Key: "vector"})
      if node.Key != "vector" { return false }
      let viewport = node.Children[0]
      if Transforming.GetVectorViewport(viewport)?.Fit != fit { return false }
      Layout().Calculate(node, 200.0F, 200.0F)
      NodeLifecycle.DisposeTree(node)
    }
    return true
  }

  func ArcSubdivisionIsTranslationInvariant() bool {
    var count = 0
    for centerX in []float64{ 0.0, 1000.0, 100000.0 } {
      let centerY = centerX * 0.5
      let path = PathBuilder(centerX - 3.0, centerY - 3.0, 6.0, 6.0)
        .MoveTo(centerX + 3.0, centerY)
        .ArcTo(3.0, 3.0, 0.0, false, true, centerX - 3.0, centerY)
        .ArcTo(3.0, 3.0, 0.0, false, true, centerX + 3.0, centerY).Close().Build()
      let geometry = PathGeometry.For(path)
      if centerX == 0.0 {
        count = geometry.QuadraticCount
        if count <= 0 || count > 128 { return false }
        for curve in geometry.Quadratics {
          let tolerance = float64(PathGeometry.ApproximationTolerance) * Math.Sqrt(2.0)
          for sample in 0 ... 257 {
            let t = float64(sample) / 256.0
            let inverse = 1.0 - t
            let x = inverse * inverse * float64(curve.X0)
              + 2.0 * inverse * t * float64(curve.CX) + t * t * float64(curve.X1)
            let y = inverse * inverse * float64(curve.Y0)
              + 2.0 * inverse * t * float64(curve.CY) + t * t * float64(curve.Y1)
            if Math.Abs(Math.Sqrt(x * x + y * y) - 3.0) > tolerance { return false }
          }
        }
      } else if geometry.QuadraticCount != count {
        return false
      }
    }
    return true
  }

  func EllipseFlatteningBoundsDeviceErrorAndEdgeCount() bool {
    for radius in []float64{3.0, 500.0} {
      let original = PathBuilder(-radius, -radius, radius * 2.0, radius * 2.0)
        .Ellipse(-radius, -radius, radius * 2.0, radius * 2.0).Build()
      let asset = VectorAsset(-radius, -radius, radius * 2.0, radius * 2.0,
        []VectorNode{VectorNode(original, VectorNodeStyle{Fill: VectorPaint(Color.White)})})
      for path in []VectorPath{original, asset.PathForNode(0)} {
        for scale in []float32{1.0F, 4.0F, 256.0F} {
          let drawing = PathGeometry.ForDrawing(path, scale)
          let geometry = PathGeometry.For(drawing)
          if geometry.EdgeCount == 0 || (radius == 3.0 && scale == 1.0F && geometry.EdgeCount > 64) {
            return false
          }
          for index in 0 ... geometry.EdgeCount {
            let edge = geometry.Edges[index]
            let x = float64(edge.X0)
            let y = float64(edge.Y0)
            let dx = float64(edge.X1) - x
            let dy = float64(edge.Y1) - y
            let lengthSquared = dx * dx + dy * dy
            let t = if lengthSquared > 0.0 { Math.Clamp(-(x * dx + y * dy) / lengthSquared, 0.0, 1.0) } else { 0.0 }
            let minimum = Math.Sqrt((x + dx * t) * (x + dx * t) + (y + dy * t) * (y + dy * t))
            let maximum = Math.Sqrt(Math.Max(x * x + y * y, float64(edge.X1) * float64(edge.X1)
              + float64(edge.Y1) * float64(edge.Y1)))
            if Math.Max(Math.Abs(minimum - radius), Math.Abs(maximum - radius)) * float64(scale) > 0.25 {
              return false
            }
          }
          if !PathGeometry.For(path, scale).Contains(0.0F, 0.0F, FillRule.NonZero) { return false }
        }
      }
    }
    return true
  }

  func LoneMoveToContoursPreserveOtherStrokes() bool {
    for closed in []bool{ false, true } {
      for position in 0 ... 3 {
        let builder = PathBuilder(0.0, 0.0, 100.0, 100.0)
        let reference = PathBuilder(0.0, 0.0, 100.0, 100.0)
        for index in 0 ... 3 {
          if index == position { builder.MoveTo(90.0, 90.0) }
          if index == 2 { continue }
          let x = 10.0 + float64(index) * 40.0
          builder.MoveTo(x, 10.0).LineTo(x + 20.0, 10.0).LineTo(x + 20.0, 40.0)
          reference.MoveTo(x, 10.0).LineTo(x + 20.0, 10.0).LineTo(x + 20.0, 40.0)
          if closed {
            builder.Close()
            reference.Close()
          }
        }
        let path = builder.Build()
        let expected = reference.Build()
        let mapping = PathGeometry.Map(path, ShapeFit.Fill, 0.0F, 0.0F, 100.0F, 100.0F)
        let cache = PathStrokeCache()
        for dashes in []DashPattern?{ nil, DashPattern([]float64{ 5.0, 3.0 }, 0.0) } {
          let actualStroke = cache.Resolve(path, mapping, 4.0F,
            StrokeCap.Round, StrokeJoin.Round, 4.0F, dashes, 0.0, 1.0)
          let expectedStroke = cache.Resolve(expected, mapping, 4.0F,
            StrokeCap.Round, StrokeJoin.Round, 4.0F, dashes, 0.0, 1.0)
          if actualStroke.CommandCount == 0 || !actualStroke.Equals(expectedStroke) { return false }
        }
      }
    }
    let lone = PathBuilder(0.0, 0.0, 100.0, 100.0).MoveTo(50.0, 50.0).Build()
    let point = PathBuilder(0.0, 0.0, 100.0, 100.0)
      .MoveTo(50.0, 50.0).LineTo(50.0, 50.0).Build()
    let mapping = PathGeometry.Map(lone, ShapeFit.Fill, 0.0F, 0.0F, 100.0F, 100.0F)
    let cache = PathStrokeCache()
    return cache.Resolve(lone, mapping, 4.0F,
      StrokeCap.Round, StrokeJoin.Round, 4.0F, nil, 0.0, 1.0).CommandCount == 0
      && cache.Resolve(point, mapping, 4.0F,
        StrokeCap.Round, StrokeJoin.Round, 4.0F, nil, 0.0, 1.0).CommandCount > 0
  }

  func ReturningQuadraticStrokePreservesExcursionAndTrim() bool {
    let path = PathBuilder(0.0, 0.0, 100.0, 100.0)
      .MoveTo(0.0, 10.0).QuadraticTo(100.0, 10.0, 1.0, 10.0).Build()
    let mapping = PathGeometry.Map(path, ShapeFit.Fill, 0.0F, 0.0F, 100.0F, 100.0F)
    let cache = PathStrokeCache()
    let outline = PathGeometry.For(cache.Resolve(path, mapping, 2.0F,
      StrokeCap.Butt, StrokeJoin.Miter, 4.0F, nil, 0.0, 1.0))
    let trimmed = PathGeometry.For(cache.Resolve(path, mapping, 2.0F,
      StrokeCap.Butt, StrokeJoin.Miter, 4.0F, nil, 0.0, 0.5))
    return outline.MaxX > 50.0F && outline.MaxX < 50.5F
      && trimmed.MaxX > 49.5F && trimmed.MaxX < 50.5F
  }

  func RoundedShapeDrawingMatchesHitTest() bool {
    let path = PathBuilder(0.0, 0.0, 100.0, 100.0)
      .MoveTo(0.0, 0.0).LineTo(100.0, 0.0).LineTo(100.0, 100.0).LineTo(0.0, 100.0).Close().Build()
    let node = Reconciler{Res: Resolver{}}.Mount(Shape{
      Path: path, Width: 100, Height: 100, Fit: ShapeFit.Fill,
      CornerRadius: 30.0, Fill: VectorPaint(Color.White),
    })
    node.Rect = Rect{ W: 100.0F, H: 100.0F }
    let drawing = PathGeometry.For(ShapeGeometry.Resolve(node, node.Rect, 1.0F).Path)
    for point in []float32{2.5F, 5.5F, 8.5F, 50.5F} {
      let inside = point >= 8.5F
      if ShapeGeometry.HitTest(node, point, point) != inside
        || drawing.Contains(point, point, FillRule.NonZero) != inside { return false }
    }
    return true
  }

  func StrokeTrimUsesGlobalContourLengthAndHitGeometry() bool {
    let path = PathBuilder(0.0, 0.0, 100.0, 20.0)
      .MoveTo(10.0, 5.0).LineTo(50.0, 5.0)
      .MoveTo(10.0, 15.0).LineTo(50.0, 15.0).Build()
    let shape = Shape{ Path: path, Width: 100, Height: 20,
      Stroke: VectorStroke(2, Color.White),
      StrokeStart: 0.25, StrokeEnd: 0.75 }
    let node = Reconciler{Res: Resolver{}}.Mount(shape)
    node.Rect = Rect{ W: 100.0F, H: 20.0F }
    node.ShapeStrokeInset = false
    if ShapeGeometry.HitTest(node, 15.0F, 5.5F)
      || !ShapeGeometry.HitTest(node, 35.0F, 5.5F)
      || !ShapeGeometry.HitTest(node, 15.0F, 15.5F)
      || ShapeGeometry.HitTest(node, 45.0F, 15.5F) { return false }
    node.Dashes = DashPattern([]float64{ 5.0, 5.0 }, 0.0)
    return ShapeGeometry.HitTest(node, 32.0F, 5.5F)
      && !ShapeGeometry.HitTest(node, 37.0F, 5.5F)
      && ShapeGeometry.HitTest(node, 12.0F, 15.5F)
      && !ShapeGeometry.HitTest(node, 17.0F, 15.5F)
  }

  func StrokeTrimPreservesFillAndOpensPartialClosedContour() bool {
    let path = PathBuilder(0.0, 0.0, 100.0, 100.0)
      .MoveTo(10.0, 10.0).LineTo(90.0, 10.0)
      .LineTo(90.0, 90.0).LineTo(10.0, 90.0).Close().Build()
    let node = Node{
      Kind: NodeKind.Shape,
      Rect: Rect{ W: 100.0F, H: 100.0F },
      ShapePath: path,
      ShapeFit: ShapeFit.Fill,
      ShapeStrokeInset: false,
      ShapeStrokeWidth: Length{ Unit: LengthUnit.Px, Value: 2.0F },
      ShapeStrokeColor: Color.White,
      StrokeStart: 0.0,
      StrokeEnd: 0.5,
    }
    if !ShapeGeometry.HitTest(node, 50.0F, 9.5F)
      || ShapeGeometry.HitTest(node, 50.0F, 90.5F)
      || !ShapeGeometry.HitTest(node, 50.0F, 50.0F)
      || ShapeGeometry.HitTest(node, 9.5F, 10.0F) {
      return false
    }
    node.ShapeStrokeCap = StrokeCap.Round
    if !ShapeGeometry.HitTest(node, 9.5F, 10.0F) { return false }
    node.StrokeEnd = 0.0
    if ShapeGeometry.HitTest(node, 50.0F, 9.5F)
      || !ShapeGeometry.HitTest(node, 50.0F, 50.0F) { return false }
    node.StrokeEnd = 1.0
    return ShapeGeometry.HitTest(node, 50.0F, 90.5F)
  }

  func StrokeTrimKeepsFullyIncludedMiddleContourClosed() bool {
    let builder = PathBuilder(0.0, 0.0, 40.0, 10.0)
    builder.MoveTo(0.0, 0.0).LineTo(10.0, 0.0)
    builder.MoveTo(20.0, 0.0).LineTo(25.0, 0.0)
      .LineTo(25.0, 5.0).LineTo(20.0, 5.0).Close()
    builder.MoveTo(30.0, 0.0).LineTo(40.0, 0.0)
    let path = builder.Build()
    let square = PathBuilder(0.0, 0.0, 40.0, 10.0)
      .MoveTo(20.0, 0.0).LineTo(25.0, 0.0)
      .LineTo(25.0, 5.0).LineTo(20.0, 5.0).Close().Build()
    let mapping = PathGeometry.Map(path, ShapeFit.Fill, 0.0F, 0.0F, 40.0F, 10.0F)
    let cache = PathStrokeCache()
    let trimmed = cache.Resolve(path, mapping, 2.0F,
      StrokeCap.Round, StrokeJoin.Miter, 4.0F, nil, 0.25, 0.75)
    let complete = cache.Resolve(square, mapping, 2.0F,
      StrokeCap.Round, StrokeJoin.Miter, 4.0F, nil, 0.0, 1.0)
    return trimmed.CommandCount != 0
      && trimmed.CommandCount == complete.CommandCount
  }

  func DashCountChangesDoNotReuseStrokeOutlines() bool {
    let path = PathBuilder(0.0, 0.0, 100.0, 20.0)
      .MoveTo(0.0, 10.0).LineTo(100.0, 10.0).Build()
    let mapping = PathGeometry.Map(path, ShapeFit.Fill, 0.0F, 0.0F, 100.0F, 20.0F)
    let shortDash = DashPattern([]float64{ 5.0, 5.0 }, 0.0)
    let longDash = DashPattern([]float64{ 5.0, 5.0, 2.0, 2.0 }, 0.0)
    let growing = PathStrokeCache()
    let shortOutline = growing.Resolve(path, mapping, 2.0F,
      StrokeCap.Butt, StrokeJoin.Miter, 4.0F, shortDash, 0.0, 1.0)
    let longOutline = growing.Resolve(path, mapping, 2.0F,
      StrokeCap.Butt, StrokeJoin.Miter, 4.0F, longDash, 0.0, 1.0)
    let shrinking = PathStrokeCache()
    let initial = shrinking.Resolve(path, mapping, 2.0F,
      StrokeCap.Butt, StrokeJoin.Miter, 4.0F, longDash, 0.0, 1.0)
    let replacement = shrinking.Resolve(path, mapping, 2.0F,
      StrokeCap.Butt, StrokeJoin.Miter, 4.0F, shortDash, 0.0, 1.0)

    return !Object.ReferenceEquals(shortOutline.payload, longOutline.payload)
      && !Object.ReferenceEquals(initial.payload, replacement.payload)
      && PathGeometry.For(shortOutline).ContourCount == 10
      && PathGeometry.For(longOutline).ContourCount == 15
  }

  func DashPhaseAndTrimReuseFlattenedContours() bool {
    let path = PathBuilder(0.0, 0.0, 100.0, 20.0)
      .MoveTo(10.0, 10.0).QuadraticTo(50.0, 0.0, 90.0, 10.0).Build()
    let mapping = PathGeometry.Map(path, ShapeFit.Fill, 0.0F, 0.0F, 100.0F, 20.0F)
    let cache = PathStrokeCache()
    let intervals = []float64{ 5.0, 5.0, 2.0 }
    let first = DashPattern(intervals, 0.0)
    intervals[0] = 100.0
    if first.Intervals.Count != 6 || first.Intervals[0] != 5.0
      || first.Intervals[3] != 5.0 { return false }
    let initial = cache.Resolve(path, mapping, 2.0F,
      StrokeCap.Round, StrokeJoin.Round, 4.0F, first, 0.0, 1.0)
    let flattened = cache.FlattenCount
    let shifted = cache.Resolve(path, mapping, 2.0F,
      StrokeCap.Round, StrokeJoin.Round, 4.0F,
      DashPattern([]float64{ 5.0, 5.0, 2.0 }, 3.0), 0.0, 1.0)
    let trimmed = cache.Resolve(path, mapping, 2.0F,
      StrokeCap.Round, StrokeJoin.Round, 4.0F, first, 0.25, 0.75)
    if flattened != 1 || cache.FlattenCount != flattened
      || initial.CommandCount == 0 || shifted.CommandCount == 0
      || trimmed.CommandCount == 0 { return false }
    let stretched = PathGeometry.Map(path, ShapeFit.Fill, 0.0F, 0.0F, 200.0F, 20.0F)
    cache.Resolve(path, stretched, 2.0F,
      StrokeCap.Round, StrokeJoin.Round, 4.0F, first, 0.0, 1.0)
    return cache.FlattenCount == flattened + 1
  }

  func DashScratchCapacityDoesNotChangeStrokeGeometry() bool {
    let path = PathBuilder(0.0, 0.0, 100.0, 20.0)
      .MoveTo(0.0, 10.0).LineTo(100.0, 10.0).Build()
    let mapping = PathGeometry.Map(path, ShapeFit.Fill, 0.0F, 0.0F, 100.0F, 20.0F)
    let cache = PathStrokeCache()
    cache.Resolve(path, mapping, 2.0F, StrokeCap.Butt, StrokeJoin.Miter, 4.0F,
      DashPattern([]float64{ 5.0, 5.0, 2.0, 2.0 }, 0.0), 0.0, 1.0)
    let pattern = DashPattern([]float64{ 5.0, 5.0 }, 0.0)
    let warmed = PathGeometry.For(cache.Resolve(path, mapping, 3.0F,
      StrokeCap.Butt, StrokeJoin.Miter, 4.0F, pattern, 0.0, 1.0))
    let fresh = PathGeometry.For(PathStrokeCache().Resolve(path, mapping, 3.0F,
      StrokeCap.Butt, StrokeJoin.Miter, 4.0F, pattern, 0.0, 1.0))
    if warmed.ContourCount != 10 || warmed.ContourCount != fresh.ContourCount { return false }

    for index in 0 ... 100 {
      let x = float32(index) + 0.5F
      if warmed.Contains(x, 10.0F, FillRule.NonZero) != fresh.Contains(x, 10.0F, FillRule.NonZero) {
        return false
      }
    }
    return true
  }

  func InvalidStrokeTrimRejectsBeforeReconciliation() bool {
    var invalidRange = false
    try { Shape{ StrokeStart: -0.1 } }
    catch (error ArgumentOutOfRangeException) { invalidRange = true }
    if !invalidRange { return false }
    let reconciler = Reconciler{Res: Resolver{}}
    let node = reconciler.Mount(Shape{ StrokeStart: 0.2, StrokeEnd: 0.8 })
    var reversed = false
    try { reconciler.Diff(node, Shape{ StrokeStart: 0.9, StrokeEnd: 0.1 }) }
    catch (error ArgumentOutOfRangeException) { reversed = true }
    return reversed && node.StrokeStart == 0.2 && node.StrokeEnd == 0.8
  }

  func AnimatedDashPhaseHasBoundedAllocation() bool {
    let builder = PathBuilder(0.0, 0.0, 1024.0, 128.0)
    builder.MoveTo(0.0, 64.0)
    for index in 0 ... 128 {
      let x = float64(index) * 8.0
      builder.QuadraticTo(x + 4.0, if index % 2 == 0 { 24.0 } else { 104.0 },
        x + 8.0, 64.0)
    }
    let path = builder.Build()
    let mapping = PathGeometry.Map(path, ShapeFit.Fill, 0.0F, 0.0F, 1024.0F, 128.0F)
    let pattern = DashPattern([]float64{ 4.0, 4.0 }, 0.0)
    let cache = PathStrokeCache()
    cache.Resolve(path, mapping, 2.0F,
      StrokeCap.Round, StrokeJoin.Round, 4.0F, pattern, 0.0, 1.0)
    let flattened = cache.FlattenCount
    let before = GC.GetAllocatedBytesForCurrentThread()
    for phase in 1 ... 33 {
      pattern.SetOffset(float64(phase))
      let outline = cache.Resolve(path, mapping, 2.0F,
        StrokeCap.Round, StrokeJoin.Round, 4.0F, pattern, 0.0, 1.0)
      if outline.CommandCount == 0 { return false }
    }
    return flattened == 1 && cache.FlattenCount == flattened
      && GC.GetAllocatedBytesForCurrentThread() - before < 33554432L
  }

  func MutableStrokeGeometryReflattensOnRevision() bool {
    let owner = VectorPathNormalizedOwner(1, 1, 0.0, 0.0, 10.0, 10.0)
    let path = VectorPath.CreateMutableNormalized(owner, 0.0, 0.0, 10.0, 10.0)
    let contours = []PathContour{ PathGeometry.Contour(0, 1, false) }
    let initial = []PathQuadratic{
      PathGeometry.Quadratic(0.0F, 0.0F, 5.0F, 0.0F, 10.0F, 0.0F),
    }
    if !path.UpdateNormalized(initial, 1, contours, 1) { return false }
    let mapping = PathGeometry.Map(path, ShapeFit.Fill, 0.0F, 0.0F, 10.0F, 10.0F)
    let cache = PathStrokeCache()
    cache.Resolve(path, mapping, 2.0F,
      StrokeCap.Butt, StrokeJoin.Miter, 4.0F, nil, 0.0, 1.0)
    if cache.FlattenCount != 1 { return false }
    let updated = []PathQuadratic{
      PathGeometry.Quadratic(0.0F, 0.0F, 5.0F, 5.0F, 10.0F, 0.0F),
    }
    if !path.UpdateNormalized(updated, 1, contours, 1) { return false }
    let outline = cache.Resolve(path, mapping, 2.0F,
      StrokeCap.Butt, StrokeJoin.Miter, 4.0F, nil, 0.0, 1.0)
    return cache.FlattenCount == 2 && outline.CommandCount != 0
  }

  func LargeStrokeConstructionHasBoundedAllocation() bool {
    let builder = PathBuilder(0.0, 0.0, 1024.0, 64.0)
    for index in 0 ... 128 {
      builder.MoveTo(float64(index) * 8.0, 8.0).LineTo(float64(index) * 8.0 + 0.01, 8.0)
    }
    let path = builder.Build()
    let mapping = PathGeometry.Map(path, ShapeFit.Fill, 0.0F, 0.0F, 1024.0F, 64.0F)
    let cache = PathStrokeCache()
    let before = GC.GetAllocatedBytesForCurrentThread()
    let outline = cache.Resolve(path, mapping, 2.0F, StrokeCap.Round, StrokeJoin.Round, 4.0F, nil, 0.0, 1.0)
    let allocated = GC.GetAllocatedBytesForCurrentThread() - before
    return allocated < 67108864L && PathGeometry.For(outline).HasClosedContour
      && PathBandEncoder.Encode(outline).WordCount > 0
  }

  func RetainedPathReconciliationHasBoundedAllocation() bool {
    let builder = PathBuilder(0.0, 0.0, 1024.0, 64.0)
    for index in 0 ... 512 {
      builder.MoveTo(float64(index) * 2.0, 8.0).LineTo(float64(index) * 2.0 + 0.01, 8.0)
    }
    let path = builder.Build()
    let reconciler = Reconciler{Res: Resolver{}}
    let node = reconciler.Mount(Shape{Width: 1024, Height: 64, Path: path, Stroke: VectorStroke(2, Color.White)})
    let next = Shape{Width: 1024, Height: 64, Path: path, Stroke: VectorStroke(2, Color.White)}
    reconciler.Diff(node, next)
    let before = GC.GetAllocatedBytesForCurrentThread()
    for index in 0 ... 32 {
      reconciler.Diff(node, Shape{Width: 1024, Height: 64, Path: path, Stroke: VectorStroke(2, Color.White)})
    }
    return GC.GetAllocatedBytesForCurrentThread() - before < 1048576L
      && node.ShapePath.Hash == path.Hash
  }

  func EqualPathsAllocateNoMemory() bool {
    let nan = VectorPathCommand{ X1: Double.NaN }
    let same = VectorPathCommand{ X1: Double.NaN, Y1: -0.0 }
    if !nan.Equals(same) {
      throw InvalidOperationException("Path command equality must treat NaN and signed zero as equal")
    }
    if nan.GetHashCode() != same.GetHashCode() {
      throw InvalidOperationException("Equal path commands must have equal hashes")
    }
    if nan.Equals(VectorPathCommand{ X1: Double.NaN, LargeArc: true }) {
      throw InvalidOperationException("Path command equality must compare LargeArc")
    }
    if nan.Equals(VectorPathCommand{ X1: Double.NaN, Kind: VectorPathCommandKind.Close }) {
      throw InvalidOperationException("Path command equality must compare Kind")
    }
    let left = PathBuilder(0.0, 0.0, 128.0, 256.0)
    let right = PathBuilder(0.0, 0.0, 128.0, 256.0)
    for index in 0 ... 128 {
      let x = float64(index % 8 * 16)
      let y = float64(index / 8 * 16)
      left.MoveTo(x, y).LineTo(x + 15.0, y).LineTo(x + 15.0, y + 15.0).LineTo(x, y + 15.0).Close()
      right.MoveTo(x, y).LineTo(x + 15.0, y).LineTo(x + 15.0, y + 15.0).LineTo(x, y + 15.0).Close()
    }
    let a = left.Build()
    let b = right.Build()
    for index in 0 ... 100 {
      if !a.Equals(b) { throw InvalidOperationException("Equal paths differ during warmup at iteration $index") }
    }
    if !GC.TryStartNoGCRegion(16777216L) {
      throw InvalidOperationException("Could not isolate path equality from GC allocation-context accounting")
    }
    var allocated int64
    var unequal = -1
    try {
      let before = GC.GetAllocatedBytesForCurrentThread()
      for index in 0 ... 1000 {
        if !a.Equals(b) {
          unequal = index
          break
        }
      }
      allocated = GC.GetAllocatedBytesForCurrentThread() - before
    } finally {
      GC.EndNoGCRegion()
    }
    if unequal >= 0 { throw InvalidOperationException("Equal paths differ at measured iteration $unequal") }
    if allocated != 0 { throw InvalidOperationException("Path equality allocated $allocated bytes. Expected zero") }
    return true
  }

  func OpenContoursUseImplicitFillClosure() bool {
    let path = PathBuilder(0.0, 0.0, 10.0, 10.0).MoveTo(1.0, 1.0).LineTo(9.0, 1.0).LineTo(1.0, 9.0).Build()
    let geometry = PathGeometry.For(path)
    let encoding = PathBandEncoder.Encode(path)
    return !geometry.HasClosedContour
      && geometry.HasFillContour
      && geometry.EdgeCount == 3
      && geometry.Contains(2.0F, 2.0F, FillRule.NonZero)
      && !geometry.Contains(8.0F, 8.0F, FillRule.NonZero)
      && encoding.CurveCount == 3
      && encoding.WordCount > 0
  }

  func OpenContoursRemainOpenForStrokeConstruction() bool {
    let path = PathBuilder(0.0, 0.0, 10.0, 10.0).MoveTo(1.0, 5.0).LineTo(9.0, 5.0).Build()
    let mapping = PathGeometry.Map(path, ShapeFit.Fill, 0.0F, 0.0F, 100.0F, 100.0F)
    let outline = PathStrokeCache.Shared.Resolve(path, mapping, 2.0F,
      StrokeCap.Butt, StrokeJoin.Miter, 4.0F, nil, 0.0, 1.0)
    return !PathGeometry.For(path).HasClosedContour
      && outline.CommandCount != 0
      && PathGeometry.For(outline).HasClosedContour
  }

  func MutableOpenContoursRefreshImplicitFillClosure() bool {
    let owner = VectorPathNormalizedOwner(3, 1, 0.0, 0.0, 10.0, 10.0)
    let path = VectorPath.CreateMutableNormalized(owner, 0.0, 0.0, 10.0, 10.0)
    let initial = []PathQuadratic{
      PathGeometry.Quadratic(1.0F, 1.0F, 5.0F, 1.0F, 9.0F, 1.0F),
      PathGeometry.Quadratic(9.0F, 1.0F, 5.0F, 5.0F, 1.0F, 9.0F),
      PathGeometry.Quadratic(1.0F, 9.0F, 1.0F, 5.0F, 1.0F, 1.0F),
    }
    let contours = []PathContour{ PathGeometry.Contour(0, 3, false) }
    if !path.UpdateNormalized(initial, 3, contours, 1) { return false }
    let geometry = PathGeometry.For(path)
    if geometry.HasClosedContour || !geometry.HasFillContour || geometry.EdgeCount != 3
      || !geometry.Contains(2.0F, 2.0F, FillRule.NonZero) {
        return false
      }
    let updated = []PathQuadratic{
      PathGeometry.Quadratic(1.0F, 1.0F, 5.0F, 1.0F, 9.0F, 1.0F),
      PathGeometry.Quadratic(9.0F, 1.0F, 9.0F, 5.0F, 9.0F, 9.0F),
      PathGeometry.Quadratic(9.0F, 9.0F, 5.0F, 5.0F, 1.0F, 1.0F),
    }
    if !path.UpdateNormalized(updated, 3, contours, 1) { return false }
    let refreshed = PathGeometry.For(path)
    return Object.ReferenceEquals(geometry, refreshed)
      && refreshed.EdgeCount == 3
      && refreshed.Contains(8.0F, 3.0F, FillRule.NonZero)
      && !refreshed.Contains(2.0F, 8.0F, FillRule.NonZero)
  }

  func GeneratedStrokeMappingUsesFullShapeBounds() bool {
    let path = PathBuilder(0.0, 0.0, 10.0, 10.0).MoveTo(2.0, 2.0).LineTo(8.0, 2.0).LineTo(8.0, 8.0).LineTo(2.0, 8.0).Close().Build()
    let node = Node{
      Kind: NodeKind.Shape,
      ShapePath: path,
      ShapeFit: ShapeFit.Fill,
      Rect: Rect{ W: 100.0F, H: 100.0F },
      ShapeStrokeWidth: Length{ Unit: LengthUnit.Px, Value: 2.0F },
      ShapeStrokeColor: Color.White,
      ShapeStrokeInset: false,
    }
    if !ShapeGeometry.HitTest(node, 15.0F, 50.0F) { return false }
    node.ShapeStrokeInset = true
    return !ShapeGeometry.HitTest(node, 15.0F, 50.0F)
  }

  func VectorViewportPreservesTranslationAndMapsShapeHits() bool {
    let root = Node{
      Kind: NodeKind.Container,
      Rect: Rect{ X: 10.0F, Y: 20.0F, W: 300.0F, H: 100.0F },
      HitTestSelf: false,
    }
    let viewport = Node{
      Kind: NodeKind.Container,
      Rect: Rect{ X: 10.0F, Y: 20.0F, W: 100.0F, H: 50.0F },
      Parent: root,
      HitTestSelf: false,
    }
    root.AddChild(viewport)
    let shape = Node{
      Kind: NodeKind.Shape,
      Rect: Rect{ X: 10.0F, Y: 20.0F, W: 100.0F, H: 50.0F },
      Parent: viewport,
      ShapePath: PathBuilder(0.0, 0.0, 100.0, 50.0).MoveTo(0.0, 0.0).LineTo(100.0, 0.0).LineTo(100.0, 50.0).LineTo(0.0, 50.0).Close().Build(),
    }
    viewport.AddChild(shape)
    Transforming.SetTranslateX(viewport, Length{ Unit: LengthUnit.Px, Value: 5.0F })
    Transforming.SetVectorViewport(viewport, VectorViewport{
      NativeWidth: 100.0,
      NativeHeight: 50.0,
      Fit: ShapeFit.Contain,
    })
    let mapped = TransformGeometry.Map(viewport, 10.0F, 20.0F)
    if !mapped.Valid || mapped.X != 70.0F || mapped.Y != 20.0F
      || Transforming.TranslateX(viewport).Value != 5.0F
      || !viewport.HasVisualTransform{
        return false
      }
    let hit = hitTopmost(root, 170.0F, 70.0F)
    guard let target = hit else { return false }
    if target != shape || hitTopmost(root, 50.0F, 70.0F) != nil {
      return false
    }
    Transforming.SetVectorViewport(viewport, nil)
    let restored = TransformGeometry.Map(viewport, 10.0F, 20.0F)
    return restored.Valid && restored.X == 15.0F && restored.Y == 20.0F
      && Transforming.TranslateX(viewport).Value == 5.0F
      && viewport.HasTransformState && viewport.HasVisualTransform
  }

  func NonScalingStrokeHitBoundsAndEncodingRetentionContract() bool {
    let node = Node{
      Kind: NodeKind.Shape, Rect: Rect{X: 10.0F, Y: 10.0F, W: 100.0F, H: 100.0F}, HitTestSelf: true,
      ShapePath: PathBuilder(0.0, 0.0, 100.0, 100.0).MoveTo(20.0, 0.0).LineTo(80.0, 0.0).Build(),
      ShapeFit: ShapeFit.None, ShapeVectorEffect: VectorEffect.NonScalingStroke,
      ShapeStrokeWidth: 6, ShapeStrokeColor: Color.White, MiterLimit: 4.0, StrokeEnd: 1.0,
    }
    let builds = PathBandEncoder.BuildCount
    if !Object.ReferenceEquals(hitTopmost(node, 60.0F, 7.5F), node)
      || !Object.ReferenceEquals(DiagnosticHitIndex(node).Hit(60.0F, 7.5F), node)
      || hitTopmost(node, 60.0F, 5.5F) != nil
      || PathBandEncoder.BuildCount != builds {
      return false
    }
    let root = Node{Kind: NodeKind.Container, Rect: Rect{X: 0.0F, Y: 0.0F, W: 200.0F, H: 200.0F}}
    let scaled = Node{
      Kind: NodeKind.Shape, Parent: root, Rect: Rect{X: 0.0F, Y: 0.0F, W: 100.0F, H: 100.0F}, HitTestSelf: true,
      ShapePath: PathBuilder(0.0, 0.0, 100.0, 100.0).MoveTo(20.0, 20.0).LineTo(80.0, 20.0).Build(),
      ShapeFit: ShapeFit.None, ShapeVectorEffect: VectorEffect.NonScalingStroke,
      ShapeStrokeWidth: 6, ShapeStrokeColor: Color.White, MiterLimit: 4.0, StrokeEnd: 1.0,
    }
    root.AddChild(scaled)
    Transforming.SetScaleX(scaled, 3.0F)
    Transforming.SetScaleY(scaled, 3.0F)
    let center = TransformGeometry.NodeToWindow(scaled, 35.0F, 20.0F)
    let inside = TransformGeometry.WindowToNode(scaled, center.X, center.Y - 2.5F)
    let outside = TransformGeometry.WindowToNode(scaled, center.X, center.Y - 4.5F)
    if !center.Valid || !inside.Valid || !ShapeGeometry.HitTest(scaled, inside.X, inside.Y)
      || !outside.Valid || ShapeGeometry.HitTest(scaled, outside.X, outside.Y) {
      return false
    }
    let paths = [256]VectorPath
    for index in 0 ... paths.Length {
      paths[index] = PathBuilder(0.0, 0.0, 400.0, 12.0)
        .MoveTo(float64(index), 1.0).LineTo(float64(index), 10.0).Build()
      let _ = PathBandEncoder.EnsureEncoded(paths[index])
    }
    let first = PathBandEncoder.EnsureEncoded(paths[0])!!
    let warmBuilds = PathBandEncoder.BuildCount
    for path in paths { let _ = PathBandEncoder.EnsureEncoded(path) }
    return PathBandEncoder.BuildCount == warmBuilds
      && Object.ReferenceEquals(PathBandEncoder.EnsureEncoded(paths[0]), first)
  }
}
