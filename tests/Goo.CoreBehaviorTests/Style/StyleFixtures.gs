package Goo

import System
import System.Collections.Generic

internal class StyleFixtures {
  func NodeDirectDefaultsMatchMetadataContract() bool {
    let direct = Node{}
    let applied = Node{}
    ApplyAllDefaults(applied)
    for field in StyleFields.InitialFields {
      if !sameStyleEntry(readField(direct, field), readField(applied, field)) {
        return false
      }
    }
    return true
  }

  func BorderRadiusDeclarationOrderContract() bool {
    let reconciler = Reconciler{Res: Resolver{}}
    let node = reconciler.Mount(Container{
      BorderTopLeftRadius: 1, BorderTopRightRadius: 2,
      BorderBottomLeftRadius: 3, BorderBottomRightRadius: 4, BorderRadius: 9,
    })
    try {
      if node.BorderTopLeftRadius.Value != 9 || node.BorderTopRightRadius.Value != 9
        || node.BorderBottomLeftRadius.Value != 9 || node.BorderBottomRightRadius.Value != 9 { return false }
      reconciler.Diff(node, Container{BorderRadius: 9, BorderTopLeftRadius: 1,
        BorderTopRightRadius: 2, BorderBottomLeftRadius: 3, BorderBottomRightRadius: 4})
      return node.BorderTopLeftRadius.Value == 1 && node.BorderTopRightRadius.Value == 2
        && node.BorderBottomLeftRadius.Value == 3 && node.BorderBottomRightRadius.Value == 4
    } finally { NodeLifecycle.DisposeTree(node) }
  }

  func BorderRadiusReorderRestoresShorthandCornerContract() bool {
    let reconciler = Reconciler{Res: Resolver{}}
    let node = reconciler.Mount(Container{BorderRadius: 9, BorderTopLeftRadius: 4})
    try {
      reconciler.Diff(node, Container{BorderTopLeftRadius: 4, BorderRadius: 9})
      return node.BorderTopLeftRadius.Value == 9
    } finally { NodeLifecycle.DisposeTree(node) }
  }

  func BorderRadiusTransitionPreservesZeroCornerContract() bool {
    let resolver = Resolver{}
    let reconciler = Reconciler{Res: resolver}
    let node = reconciler.Mount(Container{BorderRadius: 8, BorderTopLeftRadius: 0})
    try {
      reconciler.Diff(node, Container{BorderRadius: 16, BorderTopLeftRadius: 0,
        TransitionMs: 1000, TransitionEasing: Easing.Linear,
        TransitionProperties: []TransitionProperty{TransitionProperty.BorderRadius}})
      resolver.Advance(0.5)
      if node.BorderTopRightRadius.Value != 12 || node.BorderTopLeftRadius.Value != 0 { return false }
      resolver.Advance(0.5)
      return node.BorderTopRightRadius.Value == 16 && node.BorderTopLeftRadius.Value == 0
    } finally { NodeLifecycle.DisposeTree(node) }
  }

  func BorderRadiusRemovalPreservesDeclaredCornerContract() bool {
    let reconciler = Reconciler{Res: Resolver{}}
    let node = reconciler.Mount(Container{BorderRadius: 8, BorderTopLeftRadius: 4})
    try {
      reconciler.Diff(node, Container{BorderTopLeftRadius: 4})
      return node.BorderTopLeftRadius.Value == 4 && node.BorderTopRightRadius.Value == 0
    } finally { NodeLifecycle.DisposeTree(node) }
  }

  func BorderRadiusAndCornerTransitionIndependentlyContract() bool {
    let resolver = Resolver{}
    let reconciler = Reconciler{Res: resolver}
    let node = reconciler.Mount(Container{BorderRadius: 8, BorderTopLeftRadius: 4})
    try {
      reconciler.Diff(node, Container{BorderRadius: 16, BorderTopLeftRadius: 6,
        TransitionMs: 1000, TransitionEasing: Easing.Linear,
        TransitionProperties: []TransitionProperty{
          TransitionProperty.BorderRadius, TransitionProperty.BorderTopLeftRadius}})
      resolver.Advance(0.5)
      if node.BorderTopRightRadius.Value != 12 || node.BorderTopLeftRadius.Value != 5 { return false }
      resolver.Advance(0.5)
      return node.BorderTopRightRadius.Value == 16 && node.BorderTopLeftRadius.Value == 6
    } finally { NodeLifecycle.DisposeTree(node) }
  }

  func BorderRadiusTransitionWinsWhenDeclaredLastContract() bool {
    let resolver = Resolver{}
    let reconciler = Reconciler{Res: resolver}
    let node = reconciler.Mount(Container{BorderTopLeftRadius: 4, BorderRadius: 8})
    try {
      reconciler.Diff(node, Container{BorderTopLeftRadius: 4, BorderRadius: 16,
        TransitionMs: 1000, TransitionEasing: Easing.Linear,
        TransitionProperties: []TransitionProperty{TransitionProperty.BorderRadius}})
      resolver.Advance(0.5)
      if node.BorderTopLeftRadius.Value != 12 || node.BorderTopRightRadius.Value != 12
        || node.BorderBottomLeftRadius.Value != 12 || node.BorderBottomRightRadius.Value != 12 { return false }
      resolver.Advance(0.5)
      return node.BorderTopLeftRadius.Value == 16 && node.BorderTopRightRadius.Value == 16
        && node.BorderBottomLeftRadius.Value == 16 && node.BorderBottomRightRadius.Value == 16
    } finally { NodeLifecycle.DisposeTree(node) }
  }

  func BorderRadiusRemainsAfterCornerRemovalContract() bool {
    let reconciler = Reconciler{Res: Resolver{}}
    let node = reconciler.Mount(Container{BorderRadius: 9, BorderTopLeftRadius: 4})
    try {
      reconciler.Diff(node, Container{BorderRadius: 9})
      return node.BorderTopLeftRadius.Value == 9
    } finally { NodeLifecycle.DisposeTree(node) }
  }

  func PaintTransitionsFromZeroDoNotAllocateContract() bool {
    let resolver = Resolver{}
    let root = Reconciler{Res: resolver}.Mount(Container{
      TransitionMs: 1000, TransitionEasing: Easing.Linear,
      TransitionProperties: []TransitionProperty{
        TransitionProperty.OutlineWidth, TransitionProperty.OutlineColor, TransitionProperty.OutlineOffset,
        TransitionProperty.TextStrokeWidth, TransitionProperty.TextStrokeColor},
      HoverStyle: Style{
        OutlineWidth: 4, OutlineColor: Color.White, OutlineOffset: 4,
        TextStrokeWidth: 4, TextStrokeColor: Color.White},
      Text{Content: "Inherited stroke"}})
    try {
      root.Hovered = true
      resolver.Invalidate(root, false)
      resolver.Flush()
      let allocated = GC.GetAllocatedBytesForCurrentThread()
      resolver.Advance(0.25)
      let bytes = GC.GetAllocatedBytesForCurrentThread() - allocated
      if bytes != 0L { throw InvalidOperationException("First paint transition tick allocated $bytes bytes") }
      return root.OutlineWidth.Value == 1.0F && root.OutlineOffset.Value == 1.0F
        && root.TextStrokeWidth.Value == 1.0F && root.OutlineColor.A == 0.25F && root.TextStrokeColor.A == 0.25F
        && root.Children[0].TextStrokeWidth.Value == 1.0F && root.Children[0].TextStrokeColor.A == 0.25F
    } finally { NodeLifecycle.DisposeTree(root) }
  }

  func ExtendedPaintTransitionsContract() bool {
    let red = Color.Rgb(255, 0, 0)
    let blue = Color.Rgb(0, 0, 255)
    let from = LinearGradient(0.0, []GradientStop{
      GradientStop{Offset: 0.0, Color: red}, GradientStop{Offset: 1.0, Color: blue}})
    let to = LinearGradient(90.0, []GradientStop{
      GradientStop{Offset: 0.2, Color: blue}, GradientStop{Offset: 0.8, Color: red}})
    let resolver = Resolver{}
    let root = Reconciler{Res: resolver}.Mount(Container{
      TransitionMs: 1000, TransitionEasing: Easing.Linear,
      TransitionProperties: []TransitionProperty{
        TransitionProperty.OutlineWidth, TransitionProperty.OutlineColor, TransitionProperty.OutlineOffset,
        TransitionProperty.TextStrokeWidth, TransitionProperty.TextStrokeColor, TransitionProperty.TextShadow,
        TransitionProperty.BackgroundGradient, TransitionProperty.BackdropBlur},
      OutlineWidth: 2, OutlineColor: red, OutlineOffset: 1,
      TextStrokeWidth: 2, TextStrokeColor: red, BackdropBlur: 2, BackgroundGradient: from,
      TextShadow: TextShadow{OffsetX: 2, Blur: 2, Color: red},
      HoverStyle: Style{
        OutlineWidth: 4, OutlineColor: blue, OutlineOffset: -2,
        TextStrokeWidth: 4, TextStrokeColor: blue, BackdropBlur: 10, BackgroundGradient: to,
        TextShadow: TextShadow{OffsetX: 10, Blur: 6, Color: blue}},
      Text{Content: "inherited paint"},
    })
    try {
      let child = root.Children[0]
      let text = TextLayouts.For(child, 200.0F)
      root.Hovered = true
      resolver.Invalidate(root, false)
      resolver.Flush()
      resolver.Advance(0.5)
      guard let gradient = root.BackgroundGradient as LinearGradient? else { return false }
      let shadow = textShadowAt(child.TextShadows, 0)
      if root.OutlineWidth.Value != 3.0F || root.OutlineOffset.Value != -0.5F
        || !near(root.OutlineColor.R, 0.5) || !near(root.OutlineColor.B, 0.5)
        || child.TextStrokeWidth.Value != 3.0F || !near(child.TextStrokeColor.R, 0.5)
        || root.BackdropBlur != 6.0F || gradient.Angle != 45.0
        || !near(gradient.Stops[0].Offset, 0.1) || !near(gradient.Stops[1].Offset, 0.9)
        || !near(gradient.Stops[0].Color.R, 0.5) || !near(gradient.Stops[0].Color.B, 0.5)
        || shadow.OffsetX.Value != 6.0F || shadow.Blur.Value != 4.0F
        || !near(shadow.Color.R, 0.5) || !near(shadow.Color.B, 0.5)
        || TextLayouts.For(child, 200.0F) != text || from.Angle != 0.0 || to.Angle != 90.0 { return false }
      let allocated = GC.GetAllocatedBytesForCurrentThread()
      for frame in 0 ... 50 { resolver.Advance(0.001) }
      let bytes = GC.GetAllocatedBytesForCurrentThread() - allocated
      if bytes != 0L { throw InvalidOperationException("Paint transitions allocated $bytes bytes") }
      resolver.Advance(0.5)
      return root.BackgroundGradient == to && root.OutlineWidth.Value == 4.0F
        && child.TextStrokeWidth.Value == 4.0F && textShadowAt(child.TextShadows, 0).OffsetX.Value == 10.0F
        && resolver.Animating.Count == 0
    } finally { NodeLifecycle.DisposeTree(root) }
  }

  func StructuredTransitionCompatibilityContract() bool {
    let red = Color.Rgb(255, 0, 0)
    let blue = Color.Rgb(0, 0, 255)
    let a = []GradientStop{GradientStop{Offset: 0, Color: red}, GradientStop{Offset: 1, Color: blue}}
    let b = []GradientStop{GradientStop{Offset: 0.2, Color: blue}, GradientStop{Offset: 0.8, Color: red}}
    let sources = []Gradient{
      LinearGradient(0, a), RadialGradient(0.2, 0.3, 0.2, a),
      VectorLinearGradient(0, 0, 1, 1, a), VectorRadialGradient(0.2, 0.3, 0.2, 0.4, a)}
    let targets = []Gradient{
      LinearGradient(90, b), RadialGradient(0.8, 0.7, 0.8, b),
      VectorLinearGradient(0.2, 0.4, 0.8, 0.6, b), VectorRadialGradient(0.8, 0.7, 0.8, 0.6, b)}
    for i in 0 ... sources.Length {
      let progress = 0.123456789
      let resolver = Resolver{}
      let root = Reconciler{Res: resolver}.Mount(Container{
        BackgroundGradient: sources[i], TransitionMs: 1000, TransitionEasing: Easing.Linear,
        TransitionProperties: []TransitionProperty{TransitionProperty.BackgroundGradient},
        HoverStyle: Style{BackgroundGradient: targets[i]}})
      try {
        root.Hovered = true
        resolver.Invalidate(root, false)
        resolver.Flush()
        resolver.Advance(progress)
        guard let sampled = root.BackgroundGradient else { return false }
        if sampled.GetType() != sources[i].GetType() || sampled.Stops[0].Offset != 0.2 * progress
          || sampled.Stops[1].Offset != 1.0 + (0.8 - 1.0) * progress
          || !near(sampled.Stops[0].Color.R, 1.0 - progress) || !near(sampled.Stops[0].Color.B, progress) { return false }
        let correct = switch sampled {
          case value is LinearGradient: value.Angle == 90.0 * progress
          case value is RadialGradient: value.CenterX == 0.2 + (0.8 - 0.2) * progress
            && value.CenterY == 0.3 + (0.7 - 0.3) * progress && value.Radius == 0.2 + (0.8 - 0.2) * progress
          case value is VectorLinearGradient: value.X0 == 0.2 * progress && value.Y0 == 0.4 * progress
            && value.X1 == 1.0 + (0.8 - 1.0) * progress && value.Y1 == 1.0 + (0.6 - 1.0) * progress
          case value is VectorRadialGradient: value.CenterX == 0.2 + (0.8 - 0.2) * progress
            && value.CenterY == 0.3 + (0.7 - 0.3) * progress && value.RadiusX == 0.2 + (0.8 - 0.2) * progress
            && value.RadiusY == 0.4 + (0.6 - 0.4) * progress
          case _: false
        }
        if !correct { return false }
        let current = sampled.Stops[0]
        root.Hovered = false
        resolver.Invalidate(root, false)
        resolver.Flush()
        let retargeted = root.BackgroundGradient!!.Stops[0]
        if retargeted.Offset != current.Offset || retargeted.Color != current.Color { return false }
        resolver.Advance(0.5)
      } finally { NodeLifecycle.DisposeTree(root) }
    }
    for target in []Gradient{RadialGradient(red, blue), LinearGradient(red, blue, Color.White)} {
      let resolver = Resolver{}
      let root = Reconciler{Res: resolver}.Mount(Container{
        BackgroundGradient: sources[0], TransitionMs: 1000,
        TransitionProperties: []TransitionProperty{TransitionProperty.BackgroundGradient},
        HoverStyle: Style{BackgroundGradient: target}})
      root.Hovered = true
      resolver.Invalidate(root, false)
      resolver.Flush()
      let correct = root.BackgroundGradient == target && resolver.Animating.Count == 0
      NodeLifecycle.DisposeTree(root)
      if !correct { return false }
    }
    let resolver = Resolver{}
    let node = Reconciler{Res: resolver}.Mount(Text{
      Content: "shadow fade", TextShadow: TextShadow{Color: Color.Transparent},
      TransitionMs: 1000, TransitionEasing: Easing.Linear,
      TransitionProperties: []TransitionProperty{TransitionProperty.TextShadow},
      HoverStyle: Style{TextShadow: TextShadow{OffsetX: 8, Color: blue}}})
    try {
      node.Hovered = true
      resolver.Invalidate(node, false)
      resolver.Flush()
      if textShadowAt(node.TextShadows, 0).Color != Color.Transparent { return false }
      resolver.Advance(0.5)
      let shadow = textShadowAt(node.TextShadows, 0)
      if shadow.OffsetX.Value != 4.0F || shadow.Color.A != 0.5F || shadow.Color.B != 1.0F { return false }
      node.Hovered = false
      resolver.Invalidate(node, false)
      resolver.Flush()
      let retargeted = textShadowAt(node.TextShadows, 0)
      if !sameLength(retargeted.OffsetX, shadow.OffsetX) || retargeted.Color != shadow.Color { return false }
      node.Hovered = true
      node.HoverStyle = Style{TextShadows: []TextShadow{
        TextShadow{Color: red}, TextShadow{Color: blue}}}.Entries()
      resolver.Invalidate(node, false)
      resolver.Flush()
      resolver.Advance(0.0)
      return textShadowCount(node.TextShadows) == 2 && resolver.Animating.Count == 0
    } finally { NodeLifecycle.DisposeTree(node) }
  }

  func PrimitivePaintTransitionsContract() bool {
    let red = Color.Rgb(255, 0, 0)
    let blue = Color.Rgb(0, 0, 255)
    using let controller = TextEditorController(TextDocument("edit"))
    let source = DashPattern([]float64{2.2, 2.2}, -0.2)
    let target = DashPattern([]float64{6.6, 6.6}, 8.8)
    let path = PathBuilder().MoveTo(0, 0).LineTo(100, 0).LineTo(100, 100).LineTo(0, 100).Close().Build()
    let scene = (changed bool) -> {
      let stroke = VectorStroke(2, VectorPaint(Color.White))
      stroke.MiterLimit = changed ? 8.8 : 4.4
      stroke.Dashes = changed ? target : source
      return Container{Children: []Blob{
        Shape{
          Path: path, Width: 100, Height: 100, CornerRadius: changed ? 10.2 : 2.2,
          StrokeStart: changed ? 0.4 : 0.2, StrokeEnd: changed ? 0.8 : 0.6, Stroke: stroke,
          TransitionMs: 1000, TransitionEasing: Easing.Linear,
          TransitionProperties: []TransitionProperty{
            TransitionProperty.ShapeCornerRadius, TransitionProperty.StrokeStart, TransitionProperty.StrokeEnd,
            TransitionProperty.MiterLimit, TransitionProperty.DashOffset, TransitionProperty.DashIntervals}},
        TextEditor{
          Controller: controller, SelectionColor: changed ? blue : red, CaretColor: changed ? red : blue,
          TransitionMs: 1000, TransitionEasing: Easing.Linear,
          TransitionProperties: []TransitionProperty{TransitionProperty.SelectionColor, TransitionProperty.CaretColor}}}}
    }
    let resolver = Resolver{}
    let reconciler = Reconciler{Res: resolver}
    let root = reconciler.Mount(scene(false))
    try {
      let shape = root.Children[0]
      if shape.ShapeCornerRadius != 2.2 || shape.StrokeStart != 0.2 || shape.StrokeEnd != 0.6
        || shape.MiterLimit != 4.4 || shape.Dashes?.Offset != -0.2 || shape.Dashes?.Intervals[0] != 2.2 { return false }
      reconciler.Diff(root, scene(true))
      let progress = 0.123456789
      resolver.Advance(progress)
      let editor = root.Children[1]
      guard let dashes = shape.Dashes else { return false }
      if shape.ShapeCornerRadius != 2.2 + (10.2 - 2.2) * progress
        || shape.StrokeStart != 0.2 + (0.4 - 0.2) * progress || shape.StrokeEnd != 0.6 + (0.8 - 0.6) * progress
        || shape.MiterLimit != 4.4 + (8.8 - 4.4) * progress || dashes.Offset != -0.2 + (8.8 + 0.2) * progress
        || dashes.Intervals[0] != 2.2 + (6.6 - 2.2) * progress
        || !near(editor.SelectionColor.R, 1.0 - progress) || !near(editor.SelectionColor.B, progress)
        || !near(editor.EditorCaretColor.R, progress) || !near(editor.EditorCaretColor.B, 1.0 - progress)
        || source.Offset != -0.2 || source.Intervals[0] != 2.2 || target.Offset != 8.8 { return false }
      let allocated = GC.GetAllocatedBytesForCurrentThread()
      for frame in 0 ... 50 { resolver.Advance(0.001) }
      let bytes = GC.GetAllocatedBytesForCurrentThread() - allocated
      if bytes != 0L { throw InvalidOperationException("Primitive transitions allocated $bytes bytes") }
      let radius = shape.ShapeCornerRadius
      let offset = dashes.Offset
      let interval = dashes.Intervals[0]
      reconciler.Diff(root, scene(false))
      if shape.ShapeCornerRadius != radius || shape.Dashes?.Offset != offset
        || shape.Dashes?.Intervals[0] != interval { return false }
      resolver.Advance(1.0)
      if shape.ShapeCornerRadius != 2.2 || shape.StrokeStart != 0.2 || shape.StrokeEnd != 0.6
        || shape.MiterLimit != 4.4 || shape.Dashes?.Offset != -0.2 || shape.Dashes?.Intervals[0] != 2.2 { return false }
      let mismatchStroke = VectorStroke(2, VectorPaint(Color.White))
      mismatchStroke.Dashes = DashPattern([]float64{1, 2, 3, 4}, 0)
      let mismatch = Shape{
        Path: path, Stroke: mismatchStroke,
        TransitionMs: 1000, TransitionProperties: []TransitionProperty{TransitionProperty.DashIntervals}}
      let sourceStroke = VectorStroke(2, VectorPaint(Color.White))
      sourceStroke.Dashes = source
      let single = reconciler.Mount(Shape{
        Path: path, Stroke: sourceStroke,
        TransitionMs: 1000, TransitionProperties: []TransitionProperty{TransitionProperty.DashIntervals}})
      reconciler.Diff(single, mismatch)
      let correct = single.Dashes?.Intervals.Count == 4 && (single.Transitions?.Count ?? 0) == 0
      NodeLifecycle.DisposeTree(single)
      return correct
    } finally { NodeLifecycle.DisposeTree(root) }
  }

  func StyleAssignmentAfterHandOffContract() bool {
    let blob = Container{Width: 10}
    let node = Reconciler{Res: Resolver{}}.Mount(blob)
    try {
      try { blob.Width = 20 } catch (error InvalidOperationException) {
        return error.Message.Contains("Container") && error.Message.Contains("modified after it was returned to Goo")
          && node.Width.Value == 10.0F
      }
      return false
    } finally { NodeLifecycle.DisposeTree(node) }
  }

  func StateStylesFreezeAtHandOffContract() bool {
    let hover = Style{Opacity: 0.5}
    let active = Style{}
    let focus = Style{}
    let disabled = Style{}
    let blob = Container{HoverStyle: hover, ActiveStyle: active, FocusStyle: focus, DisabledStyle: disabled}
    let node = Reconciler{Res: Resolver{}}.Mount(blob)
    try {
      for style in []Style{hover, active, focus, disabled} {
        var rejected = false
        try { style.Opacity = 0.1 } catch (error InvalidOperationException) {
          rejected = error.Message.Contains("Container") && error.Message.Contains("modified after it was returned to Goo")
        }
        if !rejected { return false }
      }
      return true
    } finally { NodeLifecycle.DisposeTree(node) }
  }
  func FlexAndInsetDeclarationOrderContract() bool {
    let reconciler = Reconciler{Res: Resolver{}}
    let node = reconciler.Mount(Container{
      FlexGrow: 9, FlexShrink: 8, FlexBasis: 7, Flex: 2,
      Left: 9, Inset: Percent(10), Top: 3,
    })
    if node.FlexGrow != 2.0F || node.FlexShrink != 1.0F || node.FlexBasis.Value != 0.0F
      || node.Left.Unit != LengthUnit.Percent || node.Left.Value != 10.0F
      || node.Right.Value != 10.0F || node.Bottom.Value != 10.0F || node.Top.Value != 3.0F { return false }
    reconciler.Diff(node, Container{Flex: 2, FlexGrow: 3, FlexShrink: 4, FlexBasis: 5, Inset: 0, Left: 6})
    if node.FlexGrow != 3.0F || node.FlexShrink != 4.0F || node.FlexBasis.Value != 5.0F
      || node.Left.Value != 6.0F || node.Top.Value != 0.0F
      || node.Right.Value != 0.0F || node.Bottom.Value != 0.0F { return false }
    reconciler.Diff(node, Container{BasedOn: Style{Inset: Edges(1, 2, 3, 4)}, Top: 5, Inset: Edges{Left: 6}})
    return node.Top.Value == 5.0F && node.Right.Value == 2.0F
      && node.Bottom.Value == 3.0F && node.Left.Value == 6.0F
  }
  func WindowColorPairInheritanceContract() bool {
    let cell = WindowColorPairCell{}
    let window = Window{Root: cell, Size: LayoutSize(100, 100), }
    try {
      if window.Background != Color.White || window.Foreground != Color.Black { return false }
      window.UpdateTree()
      guard let root = window.Tree else { return false }
      if root.Color != Color.Black || root.Children[0].Color != Color.Black
        || root.Children[1].Children[0].Color != Color.Black { return false }
      let builds = cell.Builds
      let updatePair Action[ElementMetrics] = (metrics ElementMetrics) -> window.SetColors(Color.Black, Color.White)
      cell.Target.MetricsChanged += updatePair
      window.HandleResize(101, 100)
      window.UpdateTree()
      cell.Target.MetricsChanged -= updatePair
      if window.Background != Color.Black || cell.Builds != builds
        || root.Children[0].Color != Color.White
        || root.Children[1].Children[0].Color != Color.White
        || root.Children[2].Color != Color.Rgb(255, 0, 0) { return false }
      window.SetColors(Color.White, Color.Black)
      cell.FailNext = true
      cell.Rebuild()
      var threw = false
      try { window.UpdateTree() } catch (error InvalidOperationException) { threw = true }
      if !threw { return false }
      window.UpdateTree()
      if window.Background != Color.White || window.Foreground != Color.Black
        || root.Children[0].Color != Color.Black || root.Children[1].Children[0].Color != Color.Black { return false }
      window.SetColors(Color.Black, Color.White)
      window.UpdateTree()
      cell.Explicit = true
      cell.Rebuild()
      window.UpdateTree()
      guard let explicitRoot = window.Tree else { return false }
      if explicitRoot.Children[0].Color != Color.Rgb(0, 255, 0)
        || explicitRoot.Children[1].Children[0].Color != Color.Rgb(0, 255, 0) { return false }
      cell.Replace = true
      cell.Explicit = false
      cell.Rebuild()
      window.UpdateTree()
      guard let replacement = window.Tree else { return false }
      return replacement.Color == Color.White && replacement.Kind == NodeKind.Text
    } finally { window.Close() }
  }

  func RepeatedLayerDeclarationsKeepTransitionProgressContract() bool {
    let styles = []Style{
      Style{ BasedOn: Style{ Width: 100 }, Width: 200 },
      Style{ BasedOn: Style{ Margin: 100 }, Margin: 200 },
      Style{ BasedOn: Style{ MarginStart: 100 }, Margin: 200 },
    }
    for index in 0 ... styles.Length {
      let resolver = Resolver{}
      let node = Reconciler{ Res: resolver }.Mount(Container{ Width: 50, Margin: 50 })
      node.TransitionMs = 1000
      node.TransitionEasing = Easing.Linear
      node.BaseStyle = styles[index].Entries()
      resolver.Invalidate(node, false)
      resolver.Flush()
      for i in 0 ... 5 {
        resolver.Advance(0.2)
        resolver.Invalidate(node, false)
        resolver.Flush()
      }
      let target = index == 0 ? node.Width.Value : node.MarginLeft.Value
      if resolver.Animating.Count != 0 || target != 200.0F { return false }
    }
    return true
  }

  func ShaderEffectMetricsPublishCoalescesPaintContract() bool {
    let program = ShaderEffectProgram([]uint8{
      71, 69, 70, 70, 1, 0, 0, 0,
      86, 83, 80, 86, 20, 0, 0, 0,
      3, 2, 35, 7, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0,
    })
    let data = ShaderEffectData([]uint8{ 1, 2, 3, 4 })
    let effect = ShaderEffect(program)
    effect.SetData(0, data)
    let cell = MetricShaderEffectCell(effect)
    let window = Window{ Size: LayoutSize(100, 60),  Root: cell }
    var publications = 0
    cell.Target.MetricsChanged += (metrics ElementMetrics) -> {
      publications++
      data.Publish([]uint8{ 5, 6, 7, 8 })
    }
    try {
      window.UpdateTree(0.0)
      return publications == 1 && !window.UpdateTree(0.0)
    } finally {
      window.Close()
      data.Dispose()
    }
  }

  func ShaderEffectRejectsLinearProgramContract() bool {
    var rejectedHeader = false
    try {
      ShaderEffectProgram([]uint8{
        71, 69, 70, 70, 2, 0, 0, 0, 1, 0, 0, 0,
        86, 83, 80, 86, 20, 0, 0, 0,
        3, 2, 35, 7, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0,
      })
    } catch (_ ArgumentException) { rejectedHeader = true }
    if !rejectedHeader { return false }
    try {
      // OpDecorate (opcode 71, 4 words): id=1, DescriptorSet (34), set=3
      ShaderEffectProgram([]uint8{
        71, 69, 70, 70, 1, 0, 0, 0,
        86, 83, 80, 86, 36, 0, 0, 0,
        3, 2, 35, 7, 0, 0, 1, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0,
        71, 0, 4, 0, 1, 0, 0, 0, 34, 0, 0, 0, 3, 0, 0, 0,
      })
      return false
    } catch (_ ArgumentException) { return true }
  }

  func ShaderEffectOnlyReplacementContract() bool {
    let program = ShaderEffectProgram([]uint8{
      71, 69, 70, 70, 1, 0, 0, 0,
      86, 83, 80, 86, 20, 0, 0, 0,
      3, 2, 35, 7, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0,
    })
    let first = ShaderEffect(program)
    let second = ShaderEffect(program)
    let reconciler = Reconciler{ Res: Resolver{} }
    let mounted = reconciler.Mount(Container{
      Width: 64,
      Height: 32,
      BackgroundColor: Color.White,
      ShaderEffect: first,
    })
    let retained = reconciler.Diff(mounted, Container{
      Width: 64,
      Height: 32,
      BackgroundColor: Color.White,
      ShaderEffect: second,
    })
    return retained == mounted && mounted.ShaderEffect == second
  }

  func StyleConstructionContract() bool {
    let resolved = Reconciler{ Res: Resolver{} }.Mount(Container{
      Opacity: 2.0,
      BoxShadow: BoxShadow{ Blur: -8 },
      TransitionMs: -1.0,
    })
    let low = Reconciler{ Res: Resolver{} }.Mount(Container{ Opacity: -2.0, Margin: -1 })
    if resolved.Opacity != 1.0 || boxShadowCount(resolved.BoxShadows) != 1
      || boxShadowAt(resolved.BoxShadows, 0).Blur.Value != 0.0F
      || resolved.TransitionMs != 0.0 || low.Opacity != 0.0
      || low.MarginLeft.Value != -1.0F || low.MarginTop.Value != -1.0F
      || low.MarginRight.Value != -1.0F || low.MarginBottom.Value != -1.0F {
        return false
      }
    return rejectsInvalidStyleDeclarations()
  }

  func ClipPathResolutionStorageAndSnapContract() bool {
    let path = PathBuilder().MoveTo(0.0, 0.0).LineTo(1.0, 0.0).LineTo(1.0, 1.0).LineTo(0.0, 1.0).Close().Build()
    let defaults = Node{ Kind: NodeKind.Container }
    if defaults.HasClipPath || ClipPaths.Get(defaults) != nil || ClipPaths.Fit(defaults) != ShapeFit.Fill {
      return false
    }

    let resolver = Resolver{}
    let root = Reconciler{ Res: resolver }.Mount(Container{
      ClipPath: path, TransitionMs: 100.0,
      HoverStyle: Style{ ClipPathFit: ShapeFit.Contain },
    })
    guard let initial = ClipPaths.Get(root) else { return false }
    if !root.HasClipPath || !samePath(initial.Path, path) || initial.Fit != ShapeFit.Fill
      || resolver.Animating.Count != 0 {
        return false
      }

    root.Hovered = true
    resolver.Invalidate(root, false)
    resolver.Flush()
    guard let hovered = ClipPaths.Get(root) else { return false }
    if !samePath(hovered.Path, path) || hovered.Fit != ShapeFit.Contain
      || resolver.Animating.Count != 0 {
        return false
      }

    root.Hovered = false
    resolver.Invalidate(root, false)
    resolver.Flush()
    guard let restored = ClipPaths.Get(root) else { return false }
    if !samePath(restored.Path, path) || restored.Fit != ShapeFit.Fill {
      return false
    }

    root.BaseStyle = nil
    resolver.Invalidate(root, false)
    resolver.Flush()
    return !root.HasClipPath && ClipPaths.Get(root) == nil && ClipPaths.Fit(root) == ShapeFit.Fill
      && resolver.Animating.Count == 0
  }

  func LogicalEdgeTransitionContract() bool {
    let resolver = Resolver{}
    let n = Node{ Kind: NodeKind.Container }
    n.BaseStyle = Style{ Direction: Direction.LeftToRight, PaddingStart: 10, PaddingEnd: 40 }.Entries()
    n.HoverStyle = Style{ PaddingStart: 30 }.Entries()
    n.TransitionMs = 1000
    n.TransitionEasing = Easing.Linear
    n.TransitionSelection = makeTransitionSelection([]TransitionProperty{ TransitionProperty.PaddingLeft })
    resolver.Invalidate(n, true)
    resolver.Flush()
    n.Hovered = true
    resolver.Invalidate(n, false)
    resolver.Flush()
    if n.PaddingLeft.Value != 10.0F || resolver.Animating.Count != 1 { return false }
    resolver.Advance(0.5)
    if n.PaddingLeft.Value != 20.0F { return false }
    n.BaseStyle = Style{ Direction: Direction.RightToLeft, PaddingStart: 10, PaddingEnd: 40 }.Entries()
    resolver.Invalidate(n, false)
    resolver.Flush()
    if n.PaddingLeft.Value != 40.0F || n.PaddingRight.Value != 30.0F
      || n.Transitions!!.Count != 0 { return false }
    n.Hovered = false
    resolver.Invalidate(n, false)
    resolver.Flush()
    return n.PaddingLeft.Value == 40.0F && n.PaddingRight.Value == 10.0F
      && n.Transitions!!.Count == 0
  }

  func DirectionAndLogicalEdgeContract() bool {
    let defaults = Node{ Kind: NodeKind.Container }
    if defaults.Direction != Direction.Auto || defaults.TextAlign != TextAlign.Start {
      return false
    }

    let red = Color.Rgb(255, 0, 0)
    let blue = Color.Rgb(0, 0, 255)
    let ltr = Reconciler{ Res: Resolver{} }.Mount(Container{
      Direction: Direction.LeftToRight,
      Margin: Edges{ Left: 1, Right: 3 }, MarginStart: 2, MarginEnd: 4,
      Padding: Edges{ Left: 5, Right: 7 }, PaddingStart: 6, PaddingEnd: 8,
      Left: 9, Start: 10, Right: 11, End: 12,
      BorderWidth: Edges{Left: 13, Right: 15}, BorderStartWidth: 14, BorderEndWidth: 16,
      BorderColor: Edges[Color]{Left: red, Right: red}, BorderStartColor: blue, BorderEndColor: blue,
    })
    if ltr.MarginLeft.Value != 2.0F || ltr.MarginRight.Value != 4.0F
      || ltr.PaddingLeft.Value != 6.0F || ltr.PaddingRight.Value != 8.0F
      || ltr.Left.Value != 10.0F || ltr.Right.Value != 12.0F
      || ltr.BorderLeftWidth.Value != 14.0F || ltr.BorderRightWidth.Value != 16.0F
      || !sameColor(ltr.BorderLeftColor, blue) || !sameColor(ltr.BorderRightColor, blue) {
        return false
      }

    let physicalLater = Reconciler{ Res: Resolver{} }.Mount(Container{
      Direction: Direction.LeftToRight,
      MarginStart: 2, Margin: Edges{ Left: 1 },
    })
    if physicalLater.MarginLeft.Value != 1.0F { return false }

    let rtl = Reconciler{ Res: Resolver{} }.Mount(Container{
      Direction: Direction.RightToLeft,
      Margin: Edges{ Right: 1, Left: 3 }, MarginStart: 2, MarginEnd: 4,
      Padding: Edges{ Right: 5, Left: 7 }, PaddingStart: 6, PaddingEnd: 8,
      Right: 9, Start: 10, Left: 11, End: 12,
      BorderWidth: Edges{Right: 13, Left: 15}, BorderStartWidth: 14, BorderEndWidth: 16,
      BorderColor: Edges[Color]{Right: red, Left: red}, BorderStartColor: blue, BorderEndColor: blue,
    })
    if rtl.MarginRight.Value != 2.0F || rtl.MarginLeft.Value != 4.0F
      || rtl.PaddingRight.Value != 6.0F || rtl.PaddingLeft.Value != 8.0F
      || rtl.Right.Value != 10.0F || rtl.Left.Value != 12.0F
      || rtl.BorderRightWidth.Value != 14.0F || rtl.BorderLeftWidth.Value != 16.0F
      || !sameColor(rtl.BorderRightColor, blue) || !sameColor(rtl.BorderLeftColor, blue) {
        return false
      }

    let resolver = Resolver{}
    let root = Reconciler{ Res: resolver }.Mount(Container() {.Direction: Direction.LeftToRight,.TextAlign: TextAlign.End,
        Container{ MarginStart: 4, PaddingStart: 5, Start: 6,
        BorderStartWidth: 7, BorderStartColor: red},
    })
    let inherited = root.Children[0]
    if inherited.Direction != Direction.LeftToRight || inherited.TextAlign != TextAlign.End
      || inherited.MarginLeft.Value != 4.0F || inherited.MarginRight.Unit != LengthUnit.Unset
      || inherited.PaddingLeft.Value != 5.0F || inherited.Left.Value != 6.0F
      || inherited.BorderLeftWidth.Value != 7.0F || !sameColor(inherited.BorderLeftColor, red) {
        return false
      }

    root.BaseStyle = Style{
      Direction: Direction.RightToLeft, TextAlign: TextAlign.Start,
      Margin: Edges{ Right: 2 }, Padding: Edges{ Right: 3 }, Right: 4,
      BorderWidth: Edges{Right: 5}, BorderColor: Edges[Color]{Right: red},
    }.Entries()
    resolver.Invalidate(root, false)
    resolver.Flush()
    if inherited.Direction != Direction.RightToLeft || inherited.TextAlign != TextAlign.Start
      || inherited.MarginLeft.Unit != LengthUnit.Unset || inherited.MarginRight.Value != 4.0F
      || inherited.PaddingLeft.Unit != LengthUnit.Unset || inherited.PaddingRight.Value != 5.0F
      || inherited.Left.Unit != LengthUnit.Unset || inherited.Right.Value != 6.0F
      || inherited.BorderLeftWidth.Unit != LengthUnit.Unset || inherited.BorderRightWidth.Value != 7.0F
      || inherited.BorderLeftColor.A != 0.0F || !sameColor(inherited.BorderRightColor, red) {
        return false
      }

    root.HoverStyle = Style{ MarginStart: 20, PaddingStart: 21, Start: 22,
      BorderStartWidth: 23, BorderStartColor: blue }.Entries()
    root.Hovered = true
    resolver.Invalidate(root, false)
    resolver.Flush()
    if root.MarginRight.Value != 20.0F || root.PaddingRight.Value != 21.0F
      || root.Right.Value != 22.0F || root.BorderRightWidth.Value != 23.0F
      || !sameColor(root.BorderRightColor, blue) {
        return false
      }
    root.Hovered = false
    resolver.Invalidate(root, false)
    resolver.Flush()
    if root.MarginRight.Value != 2.0F || root.PaddingRight.Value != 3.0F
      || root.Right.Value != 4.0F || root.BorderRightWidth.Value != 5.0F
      || !sameColor(root.BorderRightColor, red) {
        return false
      }
    root.BaseStyle = nil
    resolver.Invalidate(root, false)
    resolver.Flush()
    if root.MarginRight.Unit != LengthUnit.Unset || root.PaddingRight.Unit != LengthUnit.Unset
      || root.Right.Unit != LengthUnit.Unset || root.BorderRightWidth.Unit != LengthUnit.Unset
      || root.BorderRightColor.A != 0.0F {
        return false
      }

    let reverse = Node{ Kind: NodeKind.Container }
    let reverseResolver = Resolver{}
    reverse.BaseStyle = Style{ Direction: Direction.LeftToRight, MarginStart: 1 }.Entries()
    reverse.HoverStyle = Style{ Margin: Edges{ Left: 9 } }.Entries()
    reverseResolver.Invalidate(reverse, true)
    reverseResolver.Flush()
    reverse.Hovered = true
    reverseResolver.Invalidate(reverse, false)
    reverseResolver.Flush()
    if reverse.MarginLeft.Value != 9.0F { return false }
    reverse.Hovered = false
    reverseResolver.Invalidate(reverse, false)
    reverseResolver.Flush()
    if reverse.MarginLeft.Value != 1.0F { return false }

    let directionState = Node{ Kind: NodeKind.Container }
    let directionStateResolver = Resolver{}
    directionState.BaseStyle = Style{
      Direction: Direction.LeftToRight, MarginStart: 1,
    }.Entries()
    directionState.HoverStyle = Style{ Direction: Direction.RightToLeft }.Entries()
    directionStateResolver.Invalidate(directionState, true)
    directionStateResolver.Flush()
    if directionState.MarginLeft.Value != 1.0F
      || directionState.MarginRight.Unit != LengthUnit.Unset{
        return false
      }
    directionState.Hovered = true
    directionStateResolver.Invalidate(directionState, false)
    directionStateResolver.Flush()
    if directionState.Direction != Direction.RightToLeft
      || directionState.MarginLeft.Unit != LengthUnit.Unset
      || directionState.MarginRight.Value != 1.0F {
        return false
      }
    directionState.Hovered = false
    directionStateResolver.Invalidate(directionState, false)
    directionStateResolver.Flush()
    if directionState.Direction != Direction.LeftToRight
      || directionState.MarginLeft.Value != 1.0F
      || directionState.MarginRight.Unit != LengthUnit.Unset{
        return false
      }

    let orderedDirectionState = Node{ Kind: NodeKind.Container }
    let orderedDirectionResolver = Resolver{}
    orderedDirectionState.BaseStyle = Style{ Direction: Direction.LeftToRight }.Entries()
    orderedDirectionState.HoverStyle = Style{
      MarginStart: 9, Direction: Direction.RightToLeft,
    }.Entries()
    orderedDirectionResolver.Invalidate(orderedDirectionState, true)
    orderedDirectionResolver.Flush()
    orderedDirectionState.Hovered = true
    orderedDirectionResolver.Invalidate(orderedDirectionState, false)
    orderedDirectionResolver.Flush()
    if orderedDirectionState.Direction != Direction.RightToLeft
      || orderedDirectionState.MarginLeft.Unit != LengthUnit.Unset
      || orderedDirectionState.MarginRight.Value != 9.0F {
        return false
      }

    let snap = Node{ Kind: NodeKind.Container }
    let snapResolver = Resolver{}
    snap.TransitionMs = 100.0
    snap.BaseStyle = Style{ MarginStart: 1 }.Entries()
    snap.HoverStyle = Style{ MarginStart: 9 }.Entries()
    snapResolver.Invalidate(snap, true)
    snapResolver.Flush()
    snap.Hovered = true
    snapResolver.Invalidate(snap, false)
    snapResolver.Flush()
    if snap.MarginLeft.Value != 1.0F || snapResolver.Animating.Count != 1 { return false }
    snapResolver.Advance(0.1)
    if snap.MarginLeft.Value != 9.0F || snapResolver.Animating.Count != 0 { return false }

    var rejectedShapeBorder = false
    try {
      let ignored = Reconciler{ Res: Resolver{} }.Mount(Shape{
        BorderStartWidth: 9, BorderStartColor: red,
      })
    } catch (error InvalidOperationException) {
      rejectedShapeBorder = true
    }
    return rejectedShapeBorder && rejectsInvalidLogicalEdgeDeclarations()
  }

  func ShorthandLogicalCascadeContract() bool {
    let authored = Style{ Margin: 1, Padding: 2 }
    guard let authoredEntries = authored.Entries() else { return false }
    if authoredEntries.Count != 2 || authoredEntries.At(0).Field != StyleField.Margin
      || authoredEntries.At(1).Field != StyleField.Padding{
        return false
      }

    let ltrShorthandLater = Reconciler{ Res: Resolver{} }.Mount(Container{
      Direction: Direction.LeftToRight,
      MarginStart: 1, Margin: 2,
      PaddingStart: 3, Padding: 4,
    })
    if ltrShorthandLater.MarginLeft.Value != 2.0F || ltrShorthandLater.MarginRight.Value != 2.0F
      || ltrShorthandLater.PaddingLeft.Value != 4.0F || ltrShorthandLater.PaddingRight.Value != 4.0F {
        return false
      }

    let ltrLogicalLater = Reconciler{ Res: Resolver{} }.Mount(Container{
      Direction: Direction.LeftToRight,
      Margin: 2, MarginStart: 1,
      Padding: 4, PaddingStart: 3,
    })
    if ltrLogicalLater.MarginLeft.Value != 1.0F || ltrLogicalLater.MarginRight.Value != 2.0F
      || ltrLogicalLater.PaddingLeft.Value != 3.0F || ltrLogicalLater.PaddingRight.Value != 4.0F {
        return false
      }

    let rtlShorthandLater = Reconciler{ Res: Resolver{} }.Mount(Container{
      Direction: Direction.RightToLeft,
      MarginStart: 1, Margin: 2,
      PaddingStart: 3, Padding: 4,
    })
    if rtlShorthandLater.MarginRight.Value != 2.0F || rtlShorthandLater.MarginLeft.Value != 2.0F
      || rtlShorthandLater.PaddingRight.Value != 4.0F || rtlShorthandLater.PaddingLeft.Value != 4.0F {
        return false
      }

    let rtlLogicalLater = Reconciler{ Res: Resolver{} }.Mount(Container{
      Direction: Direction.RightToLeft,
      Margin: 2, MarginStart: 1,
      Padding: 4, PaddingStart: 3,
    })
    if rtlLogicalLater.MarginRight.Value != 1.0F || rtlLogicalLater.MarginLeft.Value != 2.0F
      || rtlLogicalLater.PaddingRight.Value != 3.0F || rtlLogicalLater.PaddingLeft.Value != 4.0F {
        return false
      }

    let shorthandState = Node{ Kind: NodeKind.Container }
    let shorthandResolver = Resolver{}
    shorthandState.BaseStyle = Style{
      Direction: Direction.RightToLeft, MarginStart: 1, PaddingStart: 2,
    }.Entries()
    shorthandState.HoverStyle = Style{ Margin: 10, Padding: 20 }.Entries()
    shorthandResolver.Invalidate(shorthandState, true)
    shorthandResolver.Flush()
    shorthandState.Hovered = true
    shorthandResolver.Invalidate(shorthandState, false)
    shorthandResolver.Flush()
    if shorthandState.MarginLeft.Value != 10.0F || shorthandState.MarginRight.Value != 10.0F
      || shorthandState.PaddingLeft.Value != 20.0F || shorthandState.PaddingRight.Value != 20.0F {
        return false
      }

    let logicalState = Node{ Kind: NodeKind.Container }
    let logicalResolver = Resolver{}
    logicalState.BaseStyle = Style{
      Direction: Direction.RightToLeft, Margin: 10, Padding: 20,
    }.Entries()
    logicalState.HoverStyle = Style{ MarginStart: 1, PaddingStart: 2 }.Entries()
    logicalResolver.Invalidate(logicalState, true)
    logicalResolver.Flush()
    logicalState.Hovered = true
    logicalResolver.Invalidate(logicalState, false)
    logicalResolver.Flush()
    return logicalState.MarginRight.Value == 1.0F && logicalState.MarginLeft.Value == 10.0F
      && logicalState.PaddingRight.Value == 2.0F && logicalState.PaddingLeft.Value == 20.0F
  }

  func EdgesContract() bool {
    let reconciler = Reconciler{ Res: Resolver{} }
    let two = reconciler.Mount(Container{ Padding: Edges(4, 8) })
    let three = reconciler.Mount(Container{ Padding: Edges(4, 8, 12) })
    let four = reconciler.Mount(Container{ Margin: Edges(-1, 2, -3, 4) })
    let uniformOverride = reconciler.Mount(Container{ Padding: Edges(4){.Top: 6} })
    let percent = reconciler.Mount(Container{ Padding: Percent(10) })
    let edgeValue = Edges(4){.Top: 6}
    let partial = reconciler.Mount(Container{
      BasedOn: Style{ Padding: 5 },
      Padding: Edges{ Left: Percent(10) },
    })
    var invalidPadding = false
    var invalidMargin = false
    try { let ignored = Style{ Padding: Edges{ Bottom: -1 } } }
    catch (error ArgumentException) { invalidPadding = true }
    try { let ignored = Style{ Margin: Edges(Length.Auto, 2) } }
    catch (error ArgumentException) { invalidMargin = true }
    return two.PaddingTop.Value == 4.0F && two.PaddingRight.Value == 8.0F
      && two.PaddingBottom.Value == 4.0F && two.PaddingLeft.Value == 8.0F
      && three.PaddingTop.Value == 4.0F && three.PaddingRight.Value == 8.0F
      && three.PaddingBottom.Value == 12.0F && three.PaddingLeft.Value == 8.0F
      && four.MarginTop.Value == -1.0F && four.MarginRight.Value == 2.0F
      && four.MarginBottom.Value == -3.0F && four.MarginLeft.Value == 4.0F
      && uniformOverride.PaddingTop.Value == 6.0F
      && uniformOverride.PaddingRight.Value == 4.0F
      && edgeValue.Top.Value == 6.0F && edgeValue.Right.Value == 4.0F
      && percent.PaddingTop.IsPercent && percent.PaddingLeft.Value == 10.0F
      && partial.PaddingTop.Value == 5.0F && partial.PaddingRight.Value == 5.0F
      && partial.PaddingBottom.Value == 5.0F && partial.PaddingLeft.IsPercent
      && partial.PaddingLeft.Value == 10.0F && invalidPadding && invalidMargin
  }

  func DeclarationInlineSpillOrderContract() bool {
    let declaration = Style{}
    declaration.pushLength(StyleField.Width, Length{ Unit: LengthUnit.Px, Value: 10 })
    declaration.pushLength(StyleField.Height, Length{ Unit: LengthUnit.Px, Value: 20 })
    declaration.pushLength(StyleField.Width, Length{ Unit: LengthUnit.Px, Value: 30 })
    declaration.pushLength(StyleField.Gap, Length{ Unit: LengthUnit.Px, Value: 4 })
    declaration.pushLength(StyleField.Width, Length{ Unit: LengthUnit.Px, Value: 50 })
    guard let entries = declaration.Entries() else { return false }
    if entries.Count != 5 || entries.At(0).Field != StyleField.Width
      || entries.At(1).Field != StyleField.Height || entries.At(2).Field != StyleField.Width
      || entries.At(3).Field != StyleField.Gap || entries.At(4).Field != StyleField.Width{
        return false
      }
    let n = Node{ Kind: NodeKind.Container }
    n.BaseStyle = entries
    let resolver = Resolver{}
    resolver.Invalidate(n, true)
    resolver.Flush()
    if n.Width.Value != 50.0F || n.Height.Value != 20.0F || n.Gap.Value != 4.0F {
      return false
    }
    for i in 5 ... 8192 {
      declaration.pushLength(StyleField.Width, Length{ Unit: LengthUnit.Px, Value: float32(i) })
    }
    let composed = Container{ BasedOn: declaration, Height: 40 }
    let reconciler = Reconciler{ Res: Resolver{} }
    let mounted = reconciler.Mount(composed)
    reconciler.Diff(mounted, Container{ BasedOn: declaration, Height: 40 })
    return mounted.Width.Value == 8191.0F && mounted.Height.Value == 40.0F
      && mounted.Gap.Value == 4.0F
  }

  func OrderedCompositionAndGradientClearContract() bool {
    let red = Color.Rgb(255, 0, 0)
    let gradient = LinearGradient(Color.Black, Color.White)
    let baseStyle = Style{
      Padding: Edges(4){.Left: 6},
      BackgroundColor: red,
      BackgroundGradient: gradient,
    }
    let baseLater = Container{ Padding: Edges{ Left: 9 }, BasedOn: baseStyle }
    let derivedStyle = Style{
      BasedOn: baseStyle,
      Padding: Edges{ Left: 9 },
      BackgroundGradient: nil,
    }
    let localLater = Container{ BasedOn: derivedStyle, Padding: Edges{ Top: 8 } }
    baseStyle.pushLength(StyleField.PaddingLeft,
      Length{ Unit: LengthUnit.Px, Value: 99 })

    let reconciler = Reconciler{ Res: Resolver{} }
    let baseLaterNode = reconciler.Mount(baseLater)
    let localLaterNode = reconciler.Mount(localLater)
    if baseLaterNode.PaddingLeft.Value != 6.0F
      || localLaterNode.PaddingLeft.Value != 9.0F
      || localLaterNode.PaddingTop.Value != 8.0F
      || !sameColor(localLaterNode.BackgroundColor, red)
      || localLaterNode.BackgroundGradient != nil {
        return false
      }

    let resolver = Resolver{}
    let stateNode = Reconciler{ Res: resolver }.Mount(Container{
      BasedOn: baseStyle,
      HoverStyle: Style{ BackgroundGradient: nil },
    })
    if stateNode.BackgroundGradient == nil { return false }
    stateNode.Hovered = true
    resolver.Invalidate(stateNode, false)
    resolver.Flush()
    if stateNode.BackgroundGradient != nil { return false }
    stateNode.Hovered = false
    resolver.Invalidate(stateNode, false)
    resolver.Flush()
    return stateNode.BackgroundGradient != nil
  }

  func StateStyleRetentionAndEqualityContract() bool {
    let resolver = Resolver{}
    let reconciler = Reconciler{ Res: resolver }
    let node = reconciler.Mount(Container{ HoverStyle: Style{ Opacity: 0.25 } })
    guard let retained = node.HoverStyle else { return false }
    reconciler.Diff(node, Container{ HoverStyle: Style{ Opacity: 0.25 } })
    if node.HoverStyle != retained { return false }
    node.Hovered = true
    resolver.Invalidate(node, false)
    resolver.Flush()
    if node.Opacity != 0.25 { return false }
    reconciler.Diff(node, Container{ HoverStyle: Style{ Opacity: 0.5 } })
    return node.HoverStyle != retained && node.Opacity == 0.5
  }

  func BoxShadowPrecedenceCopyAndResetContract() bool {
    let red = Color.Rgb(255, 0, 0)
    let blue = Color.Rgb(0, 0, 255)
    let source = []BoxShadow{
      BoxShadow{ OffsetX: 3, Color: red },
      BoxShadow{ Inset: true, Spread: 2, Color: blue },
    }
    let copiedStyle = Style{ BoxShadows: source }
    source[0] = BoxShadow{ OffsetX: 99, Color: blue }
    let copied = Node{ Kind: NodeKind.Container }
    copied.BaseStyle = copiedStyle.Entries()
    let copiedResolver = Resolver{}
    copiedResolver.Invalidate(copied, true)
    copiedResolver.Flush()
    if boxShadowCount(copied.BoxShadows) != 2
      || boxShadowAt(copied.BoxShadows, 0).OffsetX.Value != 3.0F
      || !boxShadowAt(copied.BoxShadows, 1).Inset{
        return false
      }

    let singularThenPlural = Reconciler{ Res: Resolver{} }.Mount(Container{
      BoxShadow: BoxShadow{ OffsetX: 1, Color: red },
      BoxShadows: []BoxShadow{ BoxShadow{ OffsetX: 4, Color: blue } },
    })
    if boxShadowCount(singularThenPlural.BoxShadows) != 1
      || boxShadowAt(singularThenPlural.BoxShadows, 0).OffsetX.Value != 4.0F {
        return false
      }
    let pluralThenSingular = Reconciler{ Res: Resolver{} }.Mount(Container{
      BoxShadows: []BoxShadow{ BoxShadow{ OffsetX: 4, Color: blue } },
      BoxShadow: BoxShadow{ OffsetX: 1, Color: red },
    })
    if boxShadowAt(pluralThenSingular.BoxShadows, 0).OffsetX.Value != 1.0F {
      return false
    }

    let n = Node{ Kind: NodeKind.Container }
    let resolver = Resolver{}
    n.BaseStyle = Style{ BoxShadow: BoxShadow{ Color: red } }.Entries()
    n.HoverStyle = Style{ BoxShadows: []BoxShadow{} }.Entries()
    resolver.Invalidate(n, true)
    resolver.Flush()
    n.Hovered = true
    resolver.Invalidate(n, false)
    resolver.Flush()
    if boxShadowCount(n.BoxShadows) != 0 { return false }
    n.Hovered = false
    resolver.Invalidate(n, false)
    resolver.Flush()
    if boxShadowCount(n.BoxShadows) != 1 { return false }
    n.BaseStyle = nil
    resolver.Invalidate(n, false)
    resolver.Flush()
    return n.BoxShadows == nil
  }

  func TextShadowValueValidationContract() bool {
    let red = Color.Rgb(255, 0, 0)
    let value = TextShadow{ OffsetX: -4, OffsetY: 5, Blur: -6, Color: red }
    if value.OffsetX.Magnitude != -4.0 || value.OffsetY.Magnitude != 5.0
      || value.Blur.Magnitude != 0.0 || !sameColor(value.Color, red) {
        return false
      }
    let zero = TextShadow{}
    if !zero.OffsetX.HasMagnitude || zero.OffsetX.Magnitude != 0.0
      || !zero.OffsetY.HasMagnitude || zero.OffsetY.Magnitude != 0.0
      || !zero.Blur.HasMagnitude || zero.Blur.Magnitude != 0.0
      || zero.Color.A != 0.0F {
        return false
      }

    var percentOffset = false
    var autoBlur = false
    var invalidNumber = false
    try { let ignored = TextShadow{ OffsetX: Percent(10) } }
    catch (error ArgumentException) { percentOffset = true }
    try { let ignored = TextShadow{ Blur: Length.Auto } }
    catch (error ArgumentException) { autoBlur = true }
    try {
      let ignored = TextShadow{
        OffsetY: Length{ Unit: LengthUnit.Px, Value: float32(Double.PositiveInfinity) },
      }
    } catch (error ArgumentException) { invalidNumber = true }
    return percentOffset && autoBlur && invalidNumber
  }

  func TextShadowResolutionStorageAndDiffContract() bool {
    let red = Color.Rgb(255, 0, 0)
    let blue = Color.Rgb(0, 0, 255)
    let source = []TextShadow{
      TextShadow{ OffsetX: 3, OffsetY: 2, Color: red },
      TextShadow{ OffsetX: 99, Color: Color.Transparent },
    }
    let copiedStyle = Style{ TextShadows: source }
    source[0] = TextShadow{ OffsetX: 40, Color: blue }
    let copied = Node{ Kind: NodeKind.Text, Content: "copy" }
    copied.BaseStyle = copiedStyle.Entries()
    let copiedResolver = Resolver{}
    copiedResolver.Invalidate(copied, true)
    copiedResolver.Flush()
    if !copied.HasTextShadowState || textShadowCount(copied.TextShadows) != 2
      || textShadowAt(copied.TextShadows, 0).OffsetX.Magnitude != 3.0
      || !sameColor(textShadowAt(copied.TextShadows, 0).Color, red) {
        return false
      }

    let transparent = Reconciler{ Res: Resolver{} }.Mount(Text{
      Content: "zero",
      TextShadow: TextShadow{ OffsetX: 12, Blur: 8, Color: Color.Transparent },
    })
    if !transparent.HasTextShadowState || textShadowCount(transparent.TextShadows) != 1
      || textShadowAt(transparent.TextShadows, 0).Color.A != 0.0F {
      return false
    }

    let singularThenPlural = Reconciler{ Res: Resolver{} }.Mount(Text{
      Content: "order",
      TextShadow: TextShadow{ OffsetX: 1, Color: red },
      TextShadows: []TextShadow{ TextShadow{ OffsetX: 4, Color: blue } },
    })
    let pluralThenSingular = Reconciler{ Res: Resolver{} }.Mount(Text{
      Content: "order",
      TextShadows: []TextShadow{ TextShadow{ OffsetX: 4, Color: blue } },
      TextShadow: TextShadow{ OffsetX: 1, Color: red },
    })
    if textShadowAt(singularThenPlural.TextShadows, 0).OffsetX.Magnitude != 4.0
      || textShadowAt(pluralThenSingular.TextShadows, 0).OffsetX.Magnitude != 1.0 {
        return false
      }

    let resolver = Resolver{}
    let root = Reconciler{ Res: resolver }.Mount(Container() {.TextShadows: []TextShadow{
        TextShadow{ OffsetX: 2, Color: red },
        TextShadow{ OffsetY: 3, Blur: 4, Color: blue },
      },.TransitionMs: 100.0,.HoverStyle: Style{ TextShadow: TextShadow{ OffsetX: 8, Color: blue } },
        Text{ Content: "inherited" },
        TextEntry{ Value: "entry" },
        Container() {.TextShadows: []TextShadow{}, Text{ Content: "cleared"},
      },
    })
    let inherited = root.Children[0]
    let entry = root.Children[1]
    let cleared = root.Children[2]
    let clearedText = cleared.Children[0]
    if textShadowCount(inherited.TextShadows) != 2 || textShadowCount(entry.TextShadows) != 2
      || textShadowCount(cleared.TextShadows) != 0 || textShadowCount(clearedText.TextShadows) != 0
      || !inherited.HasTextShadowState || !entry.HasTextShadowState
      || cleared.HasTextShadowState || clearedText.HasTextShadowState{
        return false
      }
    let retainedLayout = TextLayouts.For(inherited, 100.0F)
    root.Hovered = true
    resolver.Invalidate(root, false)
    resolver.Flush()
    if textShadowCount(inherited.TextShadows) != 1
      || textShadowAt(inherited.TextShadows, 0).OffsetX.Magnitude != 8.0
      || textShadowCount(entry.TextShadows) != 1
      || TextLayouts.For(inherited, 100.0F) != retainedLayout
      || resolver.Animating.Count != 0
      || resolver.FlushEffects() != ReconcileEffects.Paint{
        return false
      }

    root.Hovered = false
    root.BaseStyle = nil
    resolver.Invalidate(root, false)
    resolver.Flush()
    if root.HasTextShadowState || inherited.HasTextShadowState || entry.HasTextShadowState
      || textShadowCount(root.TextShadows) != 0 || textShadowCount(inherited.TextShadows) != 0 {
        return false
      }

    let reconciler = Reconciler{ Res: Resolver{} }
    var textNode = reconciler.Mount(Text{
      Content: "diff", TextShadow: TextShadow{ Color: red },
    })
    textNode = reconciler.Diff(textNode, Text{
      Content: "diff", TextShadow: TextShadow{ Color: blue },
    })
    if !sameColor(textShadowAt(textNode.TextShadows, 0).Color, blue) { return false }

    var boxNode = reconciler.Mount(Container{ BoxShadow: BoxShadow{ Color: red } })
    boxNode = reconciler.Diff(boxNode, Container{ BoxShadow: BoxShadow{ Color: blue } })
    return sameColor(boxShadowAt(boxNode.BoxShadows, 0).Color, blue)
  }

  func TextStrokeResolutionStorageAndDiffContract() bool {
    let red = Color.Rgb(255, 0, 0)
    let blue = Color.Rgb(0, 0, 255)
    let defaults = Node{ Kind: NodeKind.Text }
    if defaults.HasTextStrokeState || defaults.TextStrokeWidth.Unit != LengthUnit.Unset
      || !sameColor(defaults.TextStrokeColor, Color.Transparent) {
        return false
      }

    let zero = Reconciler{ Res: Resolver{} }.Mount(Text{
      Content: "zero", TextStrokeWidth: 0, TextStrokeColor: Color.Transparent,
    })
    if zero.HasTextStrokeState || TextStroking.Visible(zero) != nil { return false }

    let resolver = Resolver{}
    let root = Reconciler{ Res: resolver }.Mount(Container() {.TextStrokeWidth: 2,.TextStrokeColor: red,.TransitionMs: 100.0,.HoverStyle: Style{ TextStrokeWidth: 4, TextStrokeColor: blue },
        Text{ Content: "inherited" },
        TextEntry{ Value: "entry" },
        Text{ Content: "width-clear", TextStrokeWidth: 0 },
        Container() {.TextStrokeColor: Color.Transparent, Text{ Content: "color-clear"},
      },
    })
    resolver.FlushEffects()
    let inherited = root.Children[0]
    let entry = root.Children[1]
    let widthClear = root.Children[2]
    let colorClear = root.Children[3]
    let colorClearText = colorClear.Children[0]
    let retained = TextLayouts.For(inherited, 100.0F)
    if TextStroking.Visible(root) == nil || TextStroking.Visible(inherited) == nil
      || TextStroking.Visible(entry) == nil || TextStroking.Visible(widthClear) != nil
      || TextStroking.Visible(colorClear) != nil || TextStroking.Visible(colorClearText) != nil {
        return false
      }

    root.Hovered = true
    resolver.Invalidate(root, false)
    resolver.Flush()
    if inherited.TextStrokeWidth.Value != 2.0F || resolver.Animating.Count != 1 { return false }
    resolver.Advance(0.05)
    if inherited.TextStrokeWidth.Value != 3.0F || entry.TextStrokeWidth.Value != 3.0F
      || !near(inherited.TextStrokeColor.R, 0.5) || !near(inherited.TextStrokeColor.B, 0.5) { return false }
    resolver.Advance(0.05)
    if inherited.TextStrokeWidth.Value != 4.0F || entry.TextStrokeWidth.Value != 4.0F
      || !sameColor(inherited.TextStrokeColor, blue)
      || TextStroking.Visible(widthClear) != nil || TextStroking.Visible(colorClearText) != nil
      || TextLayouts.For(inherited, 100.0F) != retained || resolver.Animating.Count != 0
      || resolver.FlushEffects() != ReconcileEffects.Paint{
        return false
      }

    root.Hovered = false
    root.BaseStyle = nil
    resolver.Invalidate(root, false)
    resolver.Flush()
    resolver.Advance(0.1)
    if root.HasTextStrokeState || inherited.HasTextStrokeState || entry.HasTextStrokeState
      || widthClear.HasTextStrokeState || colorClear.HasTextStrokeState
      || colorClearText.HasTextStrokeState || TextLayouts.For(inherited, 100.0F) != retained{
        return false
      }

    let reconciler = Reconciler{ Res: Resolver{} }
    var textNode = reconciler.Mount(Text{
      Content: "diff", TextStrokeWidth: 2, TextStrokeColor: red,
    })
    textNode = reconciler.Diff(textNode, Text{
      Content: "diff", TextStrokeWidth: 3, TextStrokeColor: blue,
    })
    guard let changed = TextStroking.Visible(textNode) else { return false }
    return changed.Width.Value == 3.0F && sameColor(changed.Color, blue)
  }

  func ResolvePrecedenceAndResetContract() bool {
    let n = Node{ Kind: NodeKind.Container }
    let resolver = Resolver{}
    n.BaseStyle = Style{ Opacity: 0.1, Width: 100 }.Entries()
    n.HoverStyle = Style{ Opacity: 0.4, BorderWidth: 2 }.Entries()
    n.FocusStyle = Style{ Opacity: 0.7 }.Entries()
    n.ActiveStyle = Style{ Opacity: 0.9 }.Entries()
    resolver.Invalidate(n, true)
    resolver.Flush()
    if !near(n.Opacity, 0.1) { return false }
    n.Hovered = true
    resolver.Invalidate(n, false)
    resolver.Flush()
    if !near(n.Opacity, 0.4) || n.BorderLeftWidth.Value != 2.0F { return false }
    n.Focused = true
    n.FocusVisible = true
    resolver.Invalidate(n, false)
    resolver.Flush()
    if !near(n.Opacity, 0.7) { return false }
    n.Pressed = true
    resolver.Invalidate(n, false)
    resolver.Flush()
    if !near(n.Opacity, 0.9) { return false }
    n.Pressed = false
    n.Focused = false
    n.FocusVisible = false
    n.Hovered = false
    resolver.Invalidate(n, false)
    resolver.Flush()
    if !near(n.Opacity, 0.1) || n.BorderLeftWidth.Unit != LengthUnit.Unset { return false }
    n.BaseStyle = Style{ Width: 100 }.Entries()
    resolver.Invalidate(n, false)
    resolver.Flush()
    return n.Width.Value == 100.0F && n.Opacity == 1.0
  }

  func AxisOverflowPrecedenceAndResetContract() bool {
    let shorthandThenAxis = Reconciler{ Res: Resolver{} }.Mount(Container{
      Overflow: Overflow.Scroll,
      OverflowX: Overflow.Hidden,
    })
    if shorthandThenAxis.OverflowX != Overflow.Hidden
      || shorthandThenAxis.OverflowY != Overflow.Scroll{
        return false
      }

    let axisThenShorthand = Reconciler{ Res: Resolver{} }.Mount(Container{
      OverflowX: Overflow.Hidden,
      Overflow: Overflow.Scroll,
    })
    if axisThenShorthand.OverflowX != Overflow.Scroll
      || axisThenShorthand.OverflowY != Overflow.Scroll{
        return false
      }

    let n = Node{ Kind: NodeKind.Container }
    let resolver = Resolver{}
    n.BaseStyle = Style{ Overflow: Overflow.Scroll, OverflowX: Overflow.Hidden }.Entries()
    n.HoverStyle = Style{ OverflowY: Overflow.Hidden }.Entries()
    resolver.Invalidate(n, true)
    resolver.Flush()
    if n.OverflowX != Overflow.Hidden || n.OverflowY != Overflow.Scroll { return false }
    n.Hovered = true
    resolver.Invalidate(n, false)
    resolver.Flush()
    if n.OverflowX != Overflow.Hidden || n.OverflowY != Overflow.Hidden { return false }
    n.Hovered = false
    resolver.Invalidate(n, false)
    resolver.Flush()
    if n.OverflowX != Overflow.Hidden || n.OverflowY != Overflow.Scroll { return false }
    n.BaseStyle = Style{ OverflowX: Overflow.Scroll }.Entries()
    resolver.Invalidate(n, false)
    resolver.Flush()
    return n.OverflowX == Overflow.Scroll && n.OverflowY == Overflow.Visible
  }

  func BorderEdgePrecedenceResetAndMaskContract() bool {
    let red = Color.Rgb(255, 0, 0)
    let green = Color.Rgb(0, 255, 0)
    let blue = Color.Rgb(0, 0, 255)
    let shorthandThenEdge = Reconciler{ Res: Resolver{} }.Mount(Container{
      BorderWidth: Edges(2){.Left: 5},
      BorderColor: Edges[Color](red){.Top: green},
    })
    if shorthandThenEdge.BorderLeftWidth.Value != 5.0F
      || shorthandThenEdge.BorderTopWidth.Value != 2.0F
      || shorthandThenEdge.BorderRightWidth.Value != 2.0F
      || shorthandThenEdge.BorderBottomWidth.Value != 2.0F
      || !sameColor(shorthandThenEdge.BorderLeftColor, red)
      || !sameColor(shorthandThenEdge.BorderTopColor, green)
      || !sameColor(shorthandThenEdge.BorderRightColor, red)
      || !sameColor(shorthandThenEdge.BorderBottomColor, red) {
        return false
      }

    let edgeThenShorthand = Reconciler{ Res: Resolver{} }.Mount(Container{
      BasedOn: Style{BorderWidth: Edges{Left: 5}, BorderColor: Edges[Color]{Top: green}},
      BorderWidth: 2,
      BorderColor: red,
    })
    if edgeThenShorthand.BorderLeftWidth.Value != 2.0F
      || !sameColor(edgeThenShorthand.BorderTopColor, red) {
        return false
      }

    let n = Node{ Kind: NodeKind.Container }
    let resolver = Resolver{}
    n.BaseStyle = Style{ BorderWidth: 1, BorderColor: red }.Entries()
    n.HoverStyle = Style{ BorderWidth: Edges{Right: 4}, BorderColor: Edges[Color]{Right: blue} }.Entries()
    resolver.Invalidate(n, true)
    resolver.Flush()
    n.Hovered = true
    resolver.Invalidate(n, false)
    resolver.Flush()
    if n.BorderRightWidth.Value != 4.0F || !sameColor(n.BorderRightColor, blue)
      || n.BorderLeftWidth.Value != 1.0F || !sameColor(n.BorderLeftColor, red) {
        return false
      }
    n.Hovered = false
    resolver.Invalidate(n, false)
    resolver.Flush()
    if n.BorderRightWidth.Value != 1.0F || !sameColor(n.BorderRightColor, red) {
      return false
    }

    let high = Node{ Kind: NodeKind.Container }
    let highResolver = Resolver{}
    high.BaseStyle = Style{
      TextAlign: TextAlign.Center,
      BackgroundGradient: LinearGradient(Color.Black, Color.White),
    }.Entries()
    highResolver.Invalidate(high, true)
    highResolver.Flush()
    if high.TextAlign != TextAlign.Center || high.BackgroundGradient == nil {
      return false
    }
    high.BaseStyle = nil
    highResolver.Invalidate(high, false)
    highResolver.Flush()
    return high.TextAlign == TextAlign.Start && high.BackgroundGradient == nil
  }

  func ShapeStrokeShorthandResolutionContract() bool {
    let red = Color.Rgb(255, 0, 0)
    let blue = Color.Rgb(0, 0, 255)
    let resolver = Resolver{}
    let reconciler = Reconciler{ Res: resolver }
    let n = reconciler.Mount(Shape{ Stroke: VectorStroke(2, red) })
    if n.ShapeStrokeWidth.Value != 2.0F || !sameColor(n.ShapeStrokeColor, red)
      || n.BorderLeftWidth.Unit != LengthUnit.Unset || n.BorderLeftColor.A != 0.0F {
      return false
    }
    reconciler.Diff(n, Shape{ Stroke: VectorStroke(6, blue) })
    if n.ShapeStrokeWidth.Value != 6.0F || !sameColor(n.ShapeStrokeColor, blue)
      || n.BorderLeftWidth.Unit != LengthUnit.Unset || n.BorderLeftColor.A != 0.0F {
      return false
    }
    reconciler.Diff(n, Shape{})
    return n.ShapeStrokeWidth.Unit == LengthUnit.Unset && n.ShapeStrokeColor.A == 0.0F
      && n.BorderLeftWidth.Unit == LengthUnit.Unset && n.BorderLeftColor.A == 0.0F
  }

  func ShapeStrokeTransitionContract() bool {
    let red = Color.Rgb(255, 0, 0)
    let blue = Color.Rgb(0, 0, 255)
    let resolver = Resolver{}
    let reconciler = Reconciler{ Res: resolver }
    let n = reconciler.Mount(Shape{
      Stroke: VectorStroke(2, red),
      TransitionMs: 100.0,
      TransitionEasing: Easing.Linear,
      TransitionProperties: []TransitionProperty{
        TransitionProperty.BorderWidth,
        TransitionProperty.BorderColor,
      },
    })
    reconciler.Diff(n, Shape{
      Stroke: VectorStroke(6, blue),
      TransitionMs: 100.0,
      TransitionEasing: Easing.Linear,
      TransitionProperties: []TransitionProperty{
        TransitionProperty.BorderWidth,
        TransitionProperty.BorderColor,
      },
    })
    resolver.Advance(0.05)
    if n.ShapeStrokeWidth.Value != 4.0F || n.ShapeStrokeColor.R < 0.49F
      || n.ShapeStrokeColor.R > 0.51F || n.ShapeStrokeColor.B < 0.49F
      || n.ShapeStrokeColor.B > 0.51F || resolver.Animating.Count != 1 {
        return false
      }
    resolver.Advance(0.06)
    return n.ShapeStrokeWidth.Value == 6.0F && sameColor(n.ShapeStrokeColor, blue)
      && resolver.Animating.Count == 0
  }

  func InheritedColorAfterDescendantStyleChangeContract() bool {
    let resolver = Resolver{}
    let reconciler = Reconciler{Res: resolver, DeferStyleFlush: true}
    let root = reconciler.Mount(Container(){
      .Color: Color.Black,
      Container(){
        Container{BorderColor: Color.Black, Text{Content: "inherited"}},
        Text{Content: "local", Color: Color.Rgb(255, 0, 0)},
      },
    })
    reconciler.FlushStyles()
    let parent = root.Children[0]
    let child = parent.Children[0]
    reconciler.Diff(child, Container{BorderColor: Color.White, Text{Content: "inherited"}})
    reconciler.Diff(root, Container(){
      .Color: Color.White,
      Container(){
        Container{BorderColor: Color.White, Text{Content: "inherited"}},
        Text{Content: "local", Color: Color.Rgb(255, 0, 0)},
      },
    })
    reconciler.FlushStyles()
    return root.Color == Color.White && parent.Color == Color.White
      && child.BorderLeftColor == Color.White && child.Color == Color.White
      && child.Children[0].Color == Color.White
      && parent.Children[1].Color == Color.Rgb(255, 0, 0)
      && styleMaskEmpty(child.StylePendingInheritedMask) && resolver.Flush() == 0
  }

  func TypographyInheritanceContract() bool {
    let resolver = Resolver{}
    let root = Reconciler{ Res: resolver }.Mount(Container() {.Color: Color.Rgb(255, 0, 0),.FontFamily: "base",.TextAlign: TextAlign.Right,.HoverStyle: Style{
        Color: Color.Rgb(0, 255, 0), FontFamily: "hover", TextAlign: TextAlign.Center,
      },
        Text{ Content: "inherited" },
        Text{ Content: "local", Color: Color.Rgb(0, 0, 255)},
    })
    let inherited = root.Children[0]
    let local = root.Children[1]
    if inherited.FontFamily != "base" || inherited.TextAlign != TextAlign.Right
      || !sameColor(inherited.Color, Color.Rgb(255, 0, 0))
      || local.FontFamily != "base" || !sameColor(local.Color, Color.Rgb(0, 0, 255)) {
        return false
      }
    root.Hovered = true
    resolver.Invalidate(root, false)
    resolver.Flush()
    return inherited.FontFamily == "hover" && inherited.TextAlign == TextAlign.Center
      && sameColor(inherited.Color, Color.Rgb(0, 255, 0))
      && local.FontFamily == "hover" && sameColor(local.Color, Color.Rgb(0, 0, 255))
  }

  func TextTransformInheritanceStateAndCacheContract() bool {
    let defaults = Node{ Kind: NodeKind.Text }
    if defaults.TextTransform != TextTransform.None { return false }

    let resolver = Resolver{}
    let root = Reconciler{ Res: resolver }.Mount(Container() {.TextTransform: TextTransform.Uppercase,.TransitionMs: 100.0,.HoverStyle: Style{ TextTransform: TextTransform.Lowercase },
        Text{ Content: "i I" },
        Text{ Content: "local", TextTransform: TextTransform.None },
        TextEntry{ Value: "entry"},
    })
    let inherited = root.Children[0]
    let local = root.Children[1]
    let entry = root.Children[2]
    let retained = TextLayouts.For(inherited, 100.0F)
    if inherited.TextTransform != TextTransform.Uppercase
      || local.TextTransform != TextTransform.None
      || entry.TextTransform != TextTransform.Uppercase{
        return false
      }

    root.Hovered = true
    resolver.Invalidate(root, false)
    resolver.Flush()
    if root.TextTransform != TextTransform.Lowercase
      || inherited.TextTransform != TextTransform.Lowercase
      || local.TextTransform != TextTransform.None
      || entry.TextTransform != TextTransform.Lowercase
      || TextLayouts.For(inherited, 100.0F) == retained{
        return false
      }

    root.Hovered = false
    root.BaseStyle = nil
    resolver.Invalidate(root, false)
    resolver.Flush()
    return root.TextTransform == TextTransform.None
      && inherited.TextTransform == TextTransform.None
      && local.TextTransform == TextTransform.None
      && entry.TextTransform == TextTransform.None
  }

  func TextWrapAndTrimmingStateInheritanceContract() bool {
    let defaults = Node{ Kind: NodeKind.Text }
    if defaults.TextWrap != TextWrap.Wrap || defaults.TextTrimming != TextTrimming.None {
      return false
    }

    let resolver = Resolver{}
    let root = Reconciler{ Res: resolver }.Mount(Container() {.TextWrap: TextWrap.NoWrap,.TextTrimming: TextTrimming.Ellipsis,.TransitionMs: 100.0,.HoverStyle: Style{ TextWrap: TextWrap.Wrap, TextTrimming: TextTrimming.None },
        Text{ Content: "inherited" },
        Text{ Content: "local", TextWrap: TextWrap.Wrap, TextTrimming: TextTrimming.Ellipsis},
    })
    let inherited = root.Children[0]
    let local = root.Children[1]
    if inherited.TextWrap != TextWrap.NoWrap || inherited.TextTrimming != TextTrimming.None
      || local.TextWrap != TextWrap.Wrap || local.TextTrimming != TextTrimming.Ellipsis{
        return false
      }

    root.Hovered = true
    resolver.Invalidate(root, false)
    resolver.Flush()
    if root.TextWrap != TextWrap.Wrap || root.TextTrimming != TextTrimming.None
      || inherited.TextWrap != TextWrap.Wrap || inherited.TextTrimming != TextTrimming.None
      || local.TextWrap != TextWrap.Wrap || local.TextTrimming != TextTrimming.Ellipsis{
        return false
      }

    root.Hovered = false
    resolver.Invalidate(root, false)
    resolver.Flush()
    if root.TextWrap != TextWrap.NoWrap || root.TextTrimming != TextTrimming.Ellipsis
      || inherited.TextWrap != TextWrap.NoWrap || inherited.TextTrimming != TextTrimming.None{
        return false
      }

    root.BaseStyle = nil
    resolver.Invalidate(root, false)
    resolver.Flush()
    return !(root.TextWrap != TextWrap.Wrap || root.TextTrimming != TextTrimming.None
      || inherited.TextWrap != TextWrap.Wrap || inherited.TextTrimming != TextTrimming.None
      || local.TextWrap != TextWrap.Wrap || local.TextTrimming != TextTrimming.Ellipsis)
  }

  func TextMaxLinesResolutionStateAndCacheContract() bool {
    let defaults = Node{ Kind: NodeKind.Text }
    if defaults.TextMaxLines != 0 { return false }

    let parent = Reconciler{ Res: Resolver{} }.Mount(Container() {.TextMaxLines: 1, Text{ Content: "one\ntwo"},
    })
    if parent.TextMaxLines != 1 || parent.Children[0].TextMaxLines != 0 {
      return false
    }

    let resolver = Resolver{}
    let n = Reconciler{ Res: resolver }.Mount(Text{
      Content: "one\ntwo\nthree",
      TextMaxLines: 1,
      TransitionMs: 100.0,
      HoverStyle: Style{ TextMaxLines: 2 },
    })
    resolver.FlushEffects()
    let retained = TextLayouts.For(n, 100.0F)
    if n.TextMaxLines != 1 || retained.Lines.Count != 1 || !retained.Clamped {
      return false
    }

    n.Hovered = true
    resolver.Invalidate(n, false)
    resolver.Flush()
    let expanded = TextLayouts.For(n, 100.0F)
    if n.TextMaxLines != 2 || expanded == retained || expanded.Lines.Count != 2
      || !expanded.Clamped{
        return false
      }

    n.Hovered = false
    n.BaseStyle = nil
    resolver.Invalidate(n, false)
    resolver.Flush()
    let unlimited = TextLayouts.For(n, 100.0F)
    return n.TextMaxLines == 0 && unlimited != expanded && unlimited.Lines.Count == 3
      && !unlimited.Clamped
  }

  func OutlineStateResetTransitionAndStorageContract() bool {
    let defaults = Node{ Kind: NodeKind.Container }
    if defaults.HasOutlineState || defaults.OutlineWidth.Unit != LengthUnit.Unset
      || defaults.OutlineOffset.Unit != LengthUnit.Unset
      || !sameColor(defaults.OutlineColor, Color.Transparent) {
        return false
      }

    let resolver = Resolver{}
    let root = Reconciler{ Res: resolver }.Mount(Container() {.OutlineWidth: 2,.OutlineColor: Color.Rgb(255, 0, 0),.OutlineOffset: 1,.TransitionMs: 100.0,.FocusStyle: Style{
        OutlineWidth: 4,
        OutlineColor: Color.Rgb(0, 0, 255),
        OutlineOffset: -2,
      },
        Container{},
    })
    let child = root.Children[0]
    if !root.HasOutlineState || root.OutlineWidth.Value != 2.0F
      || root.OutlineOffset.Value != 1.0F
      || !sameColor(root.OutlineColor, Color.Rgb(255, 0, 0))
      || child.HasOutlineState{
        return false
      }

    root.Focused = true
    root.FocusVisible = true
    resolver.Invalidate(root, false)
    resolver.Flush()
    if root.OutlineWidth.Value != 2.0F || resolver.Animating.Count != 1 { return false }
    resolver.Advance(0.05)
    if root.OutlineWidth.Value != 3.0F || root.OutlineOffset.Value != -0.5F
      || !near(root.OutlineColor.R, 0.5) || !near(root.OutlineColor.B, 0.5) { return false }
    resolver.Advance(0.05)
    if root.OutlineWidth.Value != 4.0F || root.OutlineOffset.Value != -2.0F
      || !sameColor(root.OutlineColor, Color.Rgb(0, 0, 255))
      || resolver.Animating.Count != 0 {
        return false
      }

    root.Focused = false
    root.FocusVisible = false
    resolver.Invalidate(root, false)
    resolver.Flush()
    resolver.Advance(0.1)
    if root.OutlineWidth.Value != 2.0F || root.OutlineOffset.Value != 1.0F
      || resolver.Animating.Count != 0 {
        return false
      }

    root.BaseStyle = nil
    resolver.Invalidate(root, false)
    resolver.Flush()
    resolver.Advance(0.1)
    return !(root.HasOutlineState || root.OutlineWidth.Unit != LengthUnit.Unset
      || root.OutlineOffset.Unit != LengthUnit.Unset
      || !sameColor(root.OutlineColor, Color.Transparent))
  }

  func VisibilityStateResetTransitionAndStorageContract() bool {
    let defaults = Node{ Kind: NodeKind.Container }
    if defaults.Visibility != Visibility.Visible { return false }

    let combined = Node{ Kind: NodeKind.Container }
    combined.Display = Display.None
    combined.Visibility = Visibility.Hidden
    combined.Display = Display.Flex
    if combined.Display != Display.Flex || combined.Visibility != Visibility.Hidden
      || !combined.PaintInputHidden{
        return false
      }
    combined.Visibility = Visibility.Visible
    if combined.PaintInputHidden { return false }

    let resolver = Resolver{}
    let root = Reconciler{ Res: resolver }.Mount(Container() {.Visibility: Visibility.Visible,.TransitionMs: 100.0,.HoverStyle: Style{ Visibility: Visibility.Hidden },
        Container{},
    })
    let child = root.Children[0]
    if root.Visibility != Visibility.Visible || child.Visibility != Visibility.Visible {
      return false
    }

    root.Hovered = true
    resolver.Invalidate(root, false)
    resolver.Flush()
    if root.Visibility != Visibility.Hidden || child.Visibility != Visibility.Visible
      || resolver.Animating.Count != 0 || canReceiveInput(child) {
        return false
      }

    root.Hovered = false
    resolver.Invalidate(root, false)
    resolver.Flush()
    if root.Visibility != Visibility.Visible || resolver.Animating.Count != 0 { return false }

    root.BaseStyle = nil
    resolver.Invalidate(root, false)
    resolver.Flush()
    return root.Visibility == Visibility.Visible
  }

  func TextDecorationInheritanceStateAndStorageContract() bool {
    let defaults = Node{ Kind: NodeKind.Text }
    if defaults.TextDecoration != TextDecoration.None || defaults.PaintInputHidden {
      return false
    }

    let resolver = Resolver{}
    let root = Reconciler{ Res: resolver }.Mount(Container() {.TextDecoration: TextDecoration.Underline,.TransitionMs: 100.0,.HoverStyle: Style{ TextDecoration: TextDecoration.LineThrough },
        Text{ Content: "inherited" },
        TextEntry{ Value: "entry" },
        Text{ Content: "clear", TextDecoration: TextDecoration.None},
    })
    let inherited = root.Children[0]
    let entry = root.Children[1]
    let cleared = root.Children[2]
    let retained = TextLayouts.For(inherited, 100.0F)
    if inherited.TextDecoration != TextDecoration.Underline
      || entry.TextDecoration != TextDecoration.Underline
      || cleared.TextDecoration != TextDecoration.None{
        return false
      }

    root.Hovered = true
    resolver.Invalidate(root, false)
    resolver.Flush()
    if inherited.TextDecoration != TextDecoration.LineThrough
      || entry.TextDecoration != TextDecoration.LineThrough
      || cleared.TextDecoration != TextDecoration.None
      || TextLayouts.For(inherited, 100.0F) != retained
      || resolver.Animating.Count != 0 {
        return false
      }

    root.Hovered = false
    root.BaseStyle = nil
    resolver.Invalidate(root, false)
    resolver.Flush()
    return !(root.TextDecoration != TextDecoration.None
      || inherited.TextDecoration != TextDecoration.None
      || entry.TextDecoration != TextDecoration.None
      || cleared.TextDecoration != TextDecoration.None)
  }

  func CursorInheritanceAndResetContract() bool {
    let resolver = Resolver{}
    let root = Reconciler{ Res: resolver }.Mount(Container() {.Cursor: Cursor.Move,.TransitionMs: 100.0,.HoverStyle: Style{ Cursor: Cursor.Crosshair },
        Text{ Content: "inherited" },
        Container{ Cursor: Cursor.Pointer},
    })
    let inherited = root.Children[0]
    let local = root.Children[1]
    if inherited.Cursor != Cursor.Move || local.Cursor != Cursor.Pointer {
      return false
    }

    root.Hovered = true
    resolver.Invalidate(root, false)
    resolver.Flush()
    if root.Cursor != Cursor.Crosshair || inherited.Cursor != Cursor.Crosshair
      || local.Cursor != Cursor.Pointer{
        return false
      }

    local.BaseStyle = nil
    resolver.Invalidate(local, false)
    resolver.Flush()
    if local.Cursor != Cursor.Crosshair { return false }

    root.Hovered = false
    resolver.Invalidate(root, false)
    resolver.Flush()
    return !(root.Cursor != Cursor.Move || inherited.Cursor != Cursor.Move
      || local.Cursor != Cursor.Move)
  }

  func ZIndexRangeStateAndResetContract() bool {
    let resolver = Resolver{}
    let root = Reconciler{ Res: resolver }.Mount(Container() {.ZIndex: 20,
        Container{ ZIndex: Int32.MinValue, HoverStyle: Style{ ZIndex: Int32.MaxValue } },
        Container{},
    })
    let child = root.Children[0]
    if root.ZIndex != 20 || child.ZIndex != Int32.MinValue || root.Children[1].ZIndex != 0 {
      return false
    }
    let low = Stacking.Children(root)
    if low[0] != child || low[1] != root.Children[1] { return false }

    child.Hovered = true
    resolver.Invalidate(child, false)
    resolver.Flush()
    let high = Stacking.Children(root)
    if child.ZIndex != Int32.MaxValue || high[0] != root.Children[1]
      || high[1] != child{
        return false
      }

    child.Hovered = false
    child.BaseStyle = nil
    resolver.Invalidate(child, false)
    resolver.Flush()
    let reset = Stacking.Children(root)
    return child.ZIndex == 0 && root.Children[1].ZIndex == 0
      && reset[0] == child && !root.StackingChildren
  }

  func TransitionInterpolationAndRetargetContract() bool {
    let n = Node{ Kind: NodeKind.Container }
    let resolver = Resolver{}
    n.TransitionMs = 100.0
    n.TransitionEasing = Easing.EaseIn
    n.BaseStyle = Style{ Opacity: 0.0 }.Entries()
    n.HoverStyle = Style{ Opacity: 1.0 }.Entries()
    resolver.Invalidate(n, true)
    resolver.Flush()
    n.Hovered = true
    resolver.Invalidate(n, false)
    resolver.Flush()
    resolver.Advance(0.05)
    if !near(n.Opacity, 0.25) { return false }
    n.Hovered = false
    resolver.Invalidate(n, false)
    resolver.Flush()
    resolver.Advance(0.05)
    if n.Opacity < 0.17 || n.Opacity > 0.20 { return false }
    resolver.Advance(0.06)
    return n.Opacity == 0.0 && resolver.Animating.Count == 0
  }

  func TransitionDelayAndPropertySelectionContract() bool {
    let n = Node{ Kind: NodeKind.Container }
    let resolver = Resolver{}
    n.TransitionMs = 100.0
    n.TransitionDelayMs = 100.0
    n.TransitionSelection = makeTransitionSelection([]TransitionProperty{
      TransitionProperty.Opacity,
    })
    n.BaseStyle = Style{ Width: 10, Opacity: 0.0 }.Entries()
    n.HoverStyle = Style{ Width: 20, Opacity: 1.0 }.Entries()
    resolver.Invalidate(n, true)
    resolver.Flush()
    n.Hovered = true
    resolver.Invalidate(n, false)
    resolver.Flush()
    if n.Width.Value != 20.0F || n.Opacity != 0.0 || resolver.Animating.Count != 1 {
      return false
    }
    resolver.VisualDirty = false
    resolver.Advance(0.05)
    if n.Opacity != 0.0 || resolver.VisualDirty { return false }
    resolver.Advance(0.075)
    if !near(n.Opacity, 0.25) { return false }

    n.Hovered = false
    resolver.Invalidate(n, false)
    resolver.Flush()
    resolver.Advance(0.05)
    if !near(n.Opacity, 0.25) { return false }
    resolver.Advance(0.10)
    if !near(n.Opacity, 0.125) { return false }

    n.TransitionSelection = makeTransitionSelection([]TransitionProperty{})
    resolver.Invalidate(n, false)
    resolver.Flush()
    resolver.Advance(0.0)
    return n.Opacity == 0.0 && resolver.Animating.Count == 0
  }

  func TransitionDeclarationContract() bool {
    let selected = []TransitionProperty{ TransitionProperty.Opacity }
    let blob = Container{
      TransitionDelayMs: -10.0,
      TransitionEasing: Easing.EaseIn,
      TransitionProperties: selected,
      Focusable: true,
      Disabled: true,
    }
    selected[0] = TransitionProperty.Width
    let first = blob.TransitionProperties
    if blob.TransitionDelayMs != 0.0 || blob.TransitionEasing != Easing.EaseIn
      || !blob.Focusable || !blob.Disabled || first.Length != 1
      || first[0] != TransitionProperty.Opacity{
        return false
      }
    first[0] = TransitionProperty.Height
    let second = blob.TransitionProperties
    let defaults = Container{}.TransitionProperties
    let empty = Container{ TransitionProperties: []TransitionProperty{} }.TransitionProperties
    let reverse = Container{
      TransitionProperties: []TransitionProperty{ TransitionProperty.Width },
      TransitionEasing: Easing.EaseOut,
    }
    return second.Length == 1 && second[0] == TransitionProperty.Opacity
      && defaults.Length == 1 && defaults[0] == TransitionProperty.All
      && empty.Length == 0 && reverse.TransitionEasing == Easing.EaseOut
      && reverse.TransitionProperties[0] == TransitionProperty.Width
  }

  func ShorthandTransitionSelectionContract() bool {
    let marginSelection = makeTransitionSelection([]TransitionProperty{ TransitionProperty.Margin })
    if !transitionSelected(marginSelection, StyleField.MarginLeft)
      || !transitionSelected(marginSelection, StyleField.MarginTop)
      || !transitionSelected(marginSelection, StyleField.MarginRight)
      || !transitionSelected(marginSelection, StyleField.MarginBottom) {
        return false
      }
    let marginProperties = transitionSelectionProperties(marginSelection)
    if marginProperties.Length != 1 || marginProperties[0] != TransitionProperty.Margin {
      return false
    }

    let margin = Node{ Kind: NodeKind.Container }
    let marginResolver = Resolver{}
    margin.TransitionMs = 100.0
    margin.TransitionEasing = Easing.Linear
    margin.TransitionSelection = marginSelection
    margin.BaseStyle = Style{ Margin: 0 }.Entries()
    margin.HoverStyle = Style{ Margin: 10 }.Entries()
    marginResolver.Invalidate(margin, true)
    marginResolver.Flush()
    margin.Hovered = true
    marginResolver.Invalidate(margin, false)
    marginResolver.Flush()
    marginResolver.Advance(0.05)
    if margin.MarginLeft.Value != 5.0F || margin.MarginTop.Value != 5.0F
      || margin.MarginRight.Value != 5.0F || margin.MarginBottom.Value != 5.0F {
        return false
      }

    let paddingSelection = makeTransitionSelection([]TransitionProperty{ TransitionProperty.PaddingLeft })
    if !transitionSelected(paddingSelection, StyleField.PaddingLeft)
      || transitionSelected(paddingSelection, StyleField.PaddingTop)
      || transitionSelected(paddingSelection, StyleField.PaddingRight)
      || transitionSelected(paddingSelection, StyleField.PaddingBottom) {
        return false
      }
    let paddingProperties = transitionSelectionProperties(paddingSelection)
    if paddingProperties.Length != 1 || paddingProperties[0] != TransitionProperty.PaddingLeft {
      return false
    }

    let padding = Node{ Kind: NodeKind.Container }
    let paddingResolver = Resolver{}
    padding.TransitionMs = 100.0
    padding.TransitionEasing = Easing.Linear
    padding.TransitionSelection = paddingSelection
    padding.BaseStyle = Style{ Padding: 0 }.Entries()
    padding.HoverStyle = Style{ Padding: 8 }.Entries()
    paddingResolver.Invalidate(padding, true)
    paddingResolver.Flush()
    padding.Hovered = true
    paddingResolver.Invalidate(padding, false)
    paddingResolver.Flush()
    if padding.PaddingLeft.Value != 0.0F || padding.PaddingTop.Value != 8.0F
      || padding.PaddingRight.Value != 8.0F || padding.PaddingBottom.Value != 8.0F {
        return false
      }
    paddingResolver.Advance(0.05)
    return padding.PaddingLeft.Value == 4.0F
  }

  func ShapeSideTransitionSelectorsSnapUniformStrokeContract() bool {
    let red = Color.Rgb(255, 0, 0)
    let blue = Color.Rgb(0, 0, 255)
    let resolver = Resolver{}
    let reconciler = Reconciler{ Res: resolver }
    let n = reconciler.Mount(Shape{
      Stroke: VectorStroke(2, red),
      TransitionMs: 100.0,
      TransitionProperties: []TransitionProperty{
        TransitionProperty.BorderLeftWidth,
        TransitionProperty.BorderLeftColor,
      },
    })
    reconciler.Diff(n, Shape{
      Stroke: VectorStroke(6, blue),
      TransitionMs: 100.0,
      TransitionProperties: []TransitionProperty{
        TransitionProperty.BorderLeftWidth,
        TransitionProperty.BorderLeftColor,
      },
    })
    return n.ShapeStrokeWidth.Value == 6.0F && sameColor(n.ShapeStrokeColor, blue)
      && resolver.Animating.Count == 0
  }

  func TransitionBlobEasingContract() bool {
    let resolver = Resolver{}
    let root = Reconciler{ Res: resolver }.Mount(Container{
      TransitionMs: 100,
      TransitionEasing: Easing.EaseIn,
      Opacity: 0.0,
      HoverStyle: Style{ Opacity: 1.0 },
    })
    root.Hovered = true
    resolver.Invalidate(root, false)
    resolver.Flush()
    resolver.Advance(0.05)
    return near(root.Opacity, 0.25)
  }

  func BoxShadowTransitionContract() bool {
    let red = Color.Rgb(255, 0, 0)
    let blue = Color.Rgb(0, 0, 255)
    let n = Node{ Kind: NodeKind.Container }
    let resolver = Resolver{}
    n.TransitionMs = 100.0
    n.TransitionEasing = Easing.Linear
    n.BaseStyle = Style{ BoxShadows: []BoxShadow{
      BoxShadow{ OffsetX: 0, Color: red },
    } }.Entries()
    n.HoverStyle = Style{ BoxShadows: []BoxShadow{
      BoxShadow{ OffsetX: 10, Color: blue },
      BoxShadow{ Inset: true, Spread: 4, Color: red },
    } }.Entries()
    resolver.Invalidate(n, true)
    resolver.Flush()
    n.Hovered = true
    resolver.Invalidate(n, false)
    resolver.Flush()
    resolver.Advance(0.05)
    if boxShadowCount(n.BoxShadows) != 2
      || boxShadowAt(n.BoxShadows, 0).OffsetX.Value != 5.0F
      || boxShadowAt(n.BoxShadows, 1).Color.A < 0.49F
      || boxShadowAt(n.BoxShadows, 1).Color.A > 0.51F
      || !boxShadowAt(n.BoxShadows, 1).Inset{
        return false
      }
    n.Hovered = false
    resolver.Invalidate(n, false)
    resolver.Flush()
    resolver.Advance(0.05)
    if boxShadowAt(n.BoxShadows, 0).OffsetX.Value != 2.5F {
      return false
    }
    resolver.Advance(0.06)
    if boxShadowCount(n.BoxShadows) != 1
      || boxShadowAt(n.BoxShadows, 0).OffsetX.Value != 0.0F
      || resolver.Animating.Count != 0 {
        return false
      }

    let mismatch = Node{ Kind: NodeKind.Container }
    let mismatchResolver = Resolver{}
    mismatch.TransitionMs = 100.0
    mismatch.BaseStyle = Style{ BoxShadow: BoxShadow{ Color: red } }.Entries()
    mismatch.HoverStyle = Style{ BoxShadow: BoxShadow{ Inset: true, Color: blue } }.Entries()
    mismatchResolver.Invalidate(mismatch, true)
    mismatchResolver.Flush()
    mismatch.Hovered = true
    mismatchResolver.Invalidate(mismatch, false)
    mismatchResolver.Flush()
    return boxShadowAt(mismatch.BoxShadows, 0).Inset
      && sameColor(boxShadowAt(mismatch.BoxShadows, 0).Color, blue)
      && mismatchResolver.Animating.Count == 0
  }

  func TransitionSnapAndResetContract() bool {
    let enums = Node{ Kind: NodeKind.Container }
    let enumResolver = Resolver{}
    enums.TransitionMs = 100.0
    enums.BaseStyle = Style{ FlexDirection: FlexDirection.Column }.Entries()
    enums.HoverStyle = Style{ FlexDirection: FlexDirection.Row }.Entries()
    enumResolver.Invalidate(enums, true)
    enumResolver.Flush()
    enums.Hovered = true
    enumResolver.Invalidate(enums, false)
    enumResolver.Flush()
    if enums.FlexDirection != FlexDirection.Row || enumResolver.Animating.Count != 0 { return false }

    let reset = Node{ Kind: NodeKind.Container }
    let resetResolver = Resolver{}
    reset.TransitionMs = 100.0
    reset.HoverStyle = Style{ Opacity: 0.5 }.Entries()
    resetResolver.Invalidate(reset, true)
    resetResolver.Flush()
    reset.Hovered = true
    resetResolver.Invalidate(reset, false)
    resetResolver.Flush()
    resetResolver.Advance(0.05)
    reset.Hovered = false
    resetResolver.Invalidate(reset, false)
    resetResolver.Flush()
    if !near(reset.Opacity, 0.75) || resetResolver.Animating.Count != 1 { return false }
    resetResolver.Advance(0.05)
    if !near(reset.Opacity, 0.875) { return false }
    resetResolver.Advance(0.06)
    return reset.Opacity == 1.0 && resetResolver.Animating.Count == 0
  }

  func StateOnlyTransitionFallbackContract() bool {
    let n = Node{ Kind: NodeKind.Container }
    let resolver = Resolver{}
    n.TransitionMs = 100.0
    n.TransitionEasing = Easing.Linear
    n.HoverStyle = Style{
      BackgroundColor: Color.Rgb(255, 0, 0),
      BoxShadow: BoxShadow{ OffsetX: 10, Color: Color.Black },
      Transform: PanelTransform{ TranslateX: 10, Scale: 2 },
    }.Entries()
    resolver.Invalidate(n, true)
    resolver.Flush()
    n.Hovered = true
    resolver.Invalidate(n, false)
    resolver.Flush()
    resolver.Advance(0.05)
    if !near(n.BackgroundColor.A, 0.5)
      || !near(boxShadowAt(n.BoxShadows, 0).OffsetX.Magnitude, 5.0)
      || !near(boxShadowAt(n.BoxShadows, 0).Color.A, 0.5)
      || !near(Transforming.TranslateX(n).Value, 5.0)
      || !near(Transforming.Scale(n), 1.5) {
        return false
      }

    n.Hovered = false
    resolver.Invalidate(n, false)
    resolver.Flush()
    if !near(n.BackgroundColor.A, 0.5)
      || !near(Transforming.TranslateX(n).Value, 5.0) {
        return false
      }
    resolver.Advance(0.05)
    if !near(n.BackgroundColor.A, 0.25)
      || !near(boxShadowAt(n.BoxShadows, 0).OffsetX.Magnitude, 2.5)
      || !near(boxShadowAt(n.BoxShadows, 0).Color.A, 0.25)
      || !near(Transforming.TranslateX(n).Value, 2.5)
      || !near(Transforming.Scale(n), 1.25) {
        return false
      }
    resolver.Advance(0.06)
    return sameColor(n.BackgroundColor, Color.Transparent)
      && boxShadowCount(n.BoxShadows) == 0
      && Transforming.TranslateX(n).Value == 0.0F
      && Transforming.Scale(n) == 1.0F
      && !n.HasTransformState && resolver.Animating.Count == 0
  }

  func TransitionTimingSnapshotContract() bool {
    let resolver = Resolver{}
    let reconciler = Reconciler{ Res: resolver }
    var n = reconciler.Mount(Container{
      Opacity: 0.0,
      BoxShadow: BoxShadow{ OffsetX: 0, Color: Color.Black },
      TransitionMs: 100.0,
      TransitionEasing: Easing.Linear,
      HoverStyle: Style{
        Opacity: 1.0,
        BoxShadow: BoxShadow{ OffsetX: 10, Color: Color.White },
      },
    })
    n.Hovered = true
    resolver.Invalidate(n, false)
    resolver.Flush()
    resolver.Advance(0.025)
    if !near(n.Opacity, 0.25)
      || !near(boxShadowAt(n.BoxShadows, 0).OffsetX.Magnitude, 2.5) {
        return false
      }

    n = reconciler.Diff(n, Container{
      Opacity: 0.0,
      BoxShadow: BoxShadow{ OffsetX: 0, Color: Color.Black },
      TransitionMs: 1000.0,
      TransitionDelayMs: 1000.0,
      TransitionEasing: Easing.EaseIn,
      HoverStyle: Style{
        Opacity: 1.0,
        BoxShadow: BoxShadow{ OffsetX: 10, Color: Color.White },
      },
    })
    resolver.Advance(0.025)
    if !near(n.Opacity, 0.5)
      || !near(boxShadowAt(n.BoxShadows, 0).OffsetX.Magnitude, 5.0) {
        return false
      }
    resolver.Advance(0.06)
    return n.Opacity == 1.0
      && boxShadowAt(n.BoxShadows, 0).OffsetX.Magnitude == 10.0
      && resolver.Animating.Count == 0
  }

  func TransformStateTransitionAndGeometryContract() bool {
    let tiny = PanelTransform{ Scale: 1.0e-8, ScaleX: 1.0e-8, ScaleY: 1.0e-8 }
    if tiny.Scale != float64(float32(1.0e-8)) || tiny.ScaleX != tiny.Scale
      || tiny.ScaleY != tiny.Scale { return false }
    let defaults = PanelTransform{}
    let explicitDefaults = PanelTransform{ Scale: 1, ScaleX: 1, ScaleY: 1 }
    let zero = PanelTransform{ Scale: 0 }
    if defaults != explicitDefaults || zero.Scale != 0.0 { return false }

    let turn = Node{ Kind: NodeKind.Container, Rect: Rect{ W: 20, H: 20 } }
    let turnResolver = Resolver{}
    turn.TransitionMs = 100.0
    turn.TransitionSelection = makeTransitionSelection([]TransitionProperty{
      TransitionProperty.Transform,
    })
    turn.BaseStyle = Style{ Transform: PanelTransform{} }.Entries()
    turn.HoverStyle = Style{ Transform: PanelTransform{ Rotate: 360 } }.Entries()
    turnResolver.Invalidate(turn, true)
    turnResolver.Flush()
    turn.Hovered = true
    turnResolver.Invalidate(turn, false)
    turnResolver.Flush()
    turnResolver.Advance(0.05)
    if Transforming.Rotate(turn) != 180.0F || !turn.HasVisualTransform { return false }
    turnResolver.Advance(0.06)
    if Transforming.Rotate(turn) != 360.0F || !turn.HasVisualTransform { return false }

    let percent = Node{ Kind: NodeKind.Container, Rect: Rect{ W: 100, H: 50 } }
    let percentResolver = Resolver{}
    percent.TransitionMs = 100.0
    percent.TransitionSelection = makeTransitionSelection([]TransitionProperty{
      TransitionProperty.Transform,
    })
    percent.BaseStyle = Style{
      Transform: PanelTransform{ TranslateX: Percent(0) },
    }.Entries()
    percent.HoverStyle = Style{
      Transform: PanelTransform{ TranslateX: Percent(50) },
    }.Entries()
    percentResolver.Invalidate(percent, true)
    percentResolver.Flush()
    if !percent.HasTransformState || percent.HasVisualTransform
      || Transforming.TranslateX(percent).Unit != LengthUnit.Percent{
        return false
      }
    percent.Hovered = true
    percentResolver.Invalidate(percent, false)
    percentResolver.Flush()
    percentResolver.Advance(0.05)
    if Transforming.TranslateX(percent).Unit != LengthUnit.Percent
      || Transforming.TranslateX(percent).Value != 25.0F {
        return false
      }

    let rec = Reconciler{ Res: Resolver{} }
    let mounted = rec.Mount(Container{ Transform: PanelTransform{ TranslateX: 12, Rotate: 30 } })
    if !mounted.HasTransformState || !mounted.HasVisualTransform { return false }
    rec.Diff(mounted, Container{})
    if mounted.HasTransformState || mounted.HasVisualTransform { return false }

    let plain = rec.Mount(Container() {.Width: 40,.Height: 30, Container{ Width: 12, Height: 8} })
    let transformed = rec.Mount(Container() {.Width: 40,.Height: 30,.Transform: PanelTransform{ TranslateX: Percent(50), Rotate: 25, Scale: 1.5 },
        Container{ Width: 12, Height: 8},
    })
    let layout = Layout()
    layout.Calculate(plain, 100.0F, 100.0F)
    layout.Calculate(transformed, 100.0F, 100.0F)
    let responsive = rec.Mount(Container{
      Width: Percent(50), Height: 20,
      Transform: PanelTransform{ TranslateX: Percent(100) },
    })
    layout.Calculate(responsive, 100.0F, 100.0F)
    let smallTranslation = TransformGeometry.Matrix(responsive).TX
    layout.Calculate(responsive, 200.0F, 100.0F)
    let largeTranslation = TransformGeometry.Matrix(responsive).TX
    return near(smallTranslation, 50.0) && near(largeTranslation, 100.0)
      && plain.Rect == transformed.Rect && plain.Children[0].Rect == transformed.Children[0].Rect
      && !transformed.Children[0].HasTransformState
  }

  private func rejectsInvalidStyleDeclarations() bool {
    var negativeSize = false
    var invalidUnit = false
    var invalidNumber = false
    var negativeOutline = false
    var percentOutline = false
    var invalidDecoration = false
    try {
      let ignored = Style{ Width: -1 }
    } catch (error ArgumentException) {
      negativeSize = true
    }
    try {
      let ignored = Style{ BorderRadius: Percent(10) }
    } catch (error ArgumentException) {
      invalidUnit = true
    }
    try {
      let ignored = Style{ Opacity: Double.NaN }
    } catch (error ArgumentException) {
      invalidNumber = true
    }
    try {
      let ignored = Style{ OutlineWidth: -1 }
    } catch (error ArgumentException) {
      negativeOutline = true
    }
    try {
      let ignored = Style{ OutlineOffset: Percent(10) }
    } catch (error ArgumentException) {
      percentOutline = true
    }
    try {
      let ignored = Style{ TextDecoration: TextDecoration(4) }
    } catch (error ArgumentException) {
      invalidDecoration = true
    }
    return negativeSize && invalidUnit && invalidNumber && negativeOutline && percentOutline
      && invalidDecoration
  }

  private func rejectsInvalidLogicalEdgeDeclarations() bool {
    var padding = false
    var margin = false
    var position = false
    var border = false
    try { let ignored = Style{ PaddingStart: -1 } }
    catch (error ArgumentException) { padding = true }
    try { let ignored = Style{ MarginEnd: Length.Auto } }
    catch (error ArgumentException) { margin = true }
    try { let ignored = Style{ Start: Length.Auto } }
    catch (error ArgumentException) { position = true }
    try { let ignored = Style{ BorderEndWidth: Percent(10) } }
    catch (error ArgumentException) { border = true }
    return padding && margin && position && border
  }

  internal func StyleFieldExhaustivenessContract(field StyleField) bool {
    guard let declaration = styleFieldDeclaration(field) else { return false }
    guard let entries = declaration.Entries(), let source = styleFieldEntry(entries, field) else {
      return false
    }
    let container = Node{ Kind: NodeKind.Container }
    let shape = Node{ Kind: NodeKind.Shape }
    if !styleFieldApplies(container, field)
      || styleFieldApplies(shape, field) != styleFieldAppliesToShape(field) {
        return false
      }
    let kindTarget = styleFieldContractTarget(container, field)
    if !styleFieldDeclarationMatchesKind(source, fieldKind(kindTarget))
      || int32(styleEffects(kindTarget)) == 0 {
        return false
      }
    let primaryKind = styleFieldUsesShapeStorage(field) ? NodeKind.Shape : NodeKind.Container
    if !styleFieldResolutionContract(field, declaration, source, primaryKind, Direction.Auto) {
      return false
    }
    if isLogicalStyleField(field)
      && !styleFieldResolutionContract(field, declaration, source, NodeKind.Container,
        Direction.RightToLeft) {
          return false
        }
    return !(styleFieldUsesShapeStorage(field)
      && !styleFieldResolutionContract(field, declaration, source, NodeKind.Container,
        Direction.Auto))
  }

  private func styleFieldResolutionContract(field StyleField, declaration Style,
    source StyleEntry, kind NodeKind, direction Direction) bool{
      let n = Node{ Kind: kind, Direction: direction }
      n.BaseStyle = declaration.Entries()
      let resolver = Resolver{}
      resolver.Invalidate(n, true)
      resolver.Flush()
      let targets = styleFieldContractTargets(n, field)
      for target in targets {
        var expected = source
        expected.Field = target
        if !sameStyleEntry(readField(n, target), expected) { return false }
      }
      n.BaseStyle = nil
      resolver.Invalidate(n, false)
      resolver.Flush()
      for target in targets {
        if !sameStyleEntry(readField(n, target), defaultStyleEntry(target)) { return false }
      }
      return true
    }

  private func styleFieldContractTargets(n Node, field StyleField) []StyleField {
    switch field {
      case StyleField.Padding {
        return []StyleField{ StyleField.PaddingLeft, StyleField.PaddingTop,
          StyleField.PaddingRight, StyleField.PaddingBottom }
      }
      case StyleField.Margin {
        return []StyleField{ StyleField.MarginLeft, StyleField.MarginTop,
          StyleField.MarginRight, StyleField.MarginBottom }
      }
      default { return []StyleField{ styleFieldContractTarget(n, field) } }
    }
  }

  private func styleFieldContractTarget(n Node, field StyleField) StyleField {
    if field == StyleField.ShapeStrokeWidth && n.Kind != NodeKind.Shape {
      return StyleField.BorderLeftWidth
    }
    if field == StyleField.ShapeStrokeColor && n.Kind != NodeKind.Shape {
      return StyleField.BorderLeftColor
    }
    let rtl = n.Direction == Direction.RightToLeft
    return switch field {
      case StyleField.MarginStart: rtl ? StyleField.MarginRight : StyleField.MarginLeft
      case StyleField.MarginEnd: rtl ? StyleField.MarginLeft : StyleField.MarginRight
      case StyleField.PaddingStart: rtl ? StyleField.PaddingRight : StyleField.PaddingLeft
      case StyleField.PaddingEnd: rtl ? StyleField.PaddingLeft : StyleField.PaddingRight
      case StyleField.Start: rtl ? StyleField.Right : StyleField.Left
      case StyleField.End: rtl ? StyleField.Left : StyleField.Right
      case StyleField.BorderStartWidth: rtl ? StyleField.BorderRightWidth : StyleField.BorderLeftWidth
      case StyleField.BorderEndWidth: rtl ? StyleField.BorderLeftWidth : StyleField.BorderRightWidth
      case StyleField.BorderStartColor: rtl ? StyleField.BorderRightColor : StyleField.BorderLeftColor
      case StyleField.BorderEndColor: rtl ? StyleField.BorderLeftColor : StyleField.BorderRightColor
      case _: field
    }
  }

  private func styleFieldUsesShapeStorage(field StyleField) bool -> field == StyleField.ShapeStrokeWidth || field == StyleField.ShapeStrokeColor

  private func styleFieldAppliesToShape(field StyleField) bool -> field != StyleField.BorderLeftWidth && field != StyleField.BorderTopWidth
    && field != StyleField.BorderRightWidth && field != StyleField.BorderBottomWidth
    && field != StyleField.BorderLeftColor && field != StyleField.BorderTopColor
    && field != StyleField.BorderRightColor && field != StyleField.BorderBottomColor
    && field != StyleField.BorderStartWidth && field != StyleField.BorderEndWidth
    && field != StyleField.BorderStartColor && field != StyleField.BorderEndColor

  private func styleFieldDeclarationMatchesKind(entry StyleEntry, kind FieldKind) bool -> switch kind {
    case FieldKind.KLength: entry.B == float32(int32(LengthUnit.Px))
    case FieldKind.KColor: entry.D == 1.0F
    case FieldKind.KScalar: entry.A != 0.0F
    case FieldKind.KFloat64: entryFloat64(entry) != 0.0
    case FieldKind.KEnum: entry.A != 0.0F || entry.B != 0.0F
    case FieldKind.KString: entryText(entry) == "style-field-contract"
    case FieldKind.KGradient: entry.Payload != nil
    case FieldKind.KBoxShadows: entry.Payload != nil
    case FieldKind.KPath: entry.Payload != nil
    case FieldKind.KImageSource: entry.Payload == nil
    case FieldKind.KShaderEffect: entry.Payload != nil
    case FieldKind.KScrollbar: entryScrollbar(entry) != nil
    case FieldKind.KDashes: entryDashes(entry) != nil
  }

  private func styleFieldEntry(entries StyleEntries, field StyleField) StyleEntry? {
    for i in 0 ... entries.Count {
      let entry = entries.At(i)
      if entry.Field == field { return entry }
    }
    return nil
  }

  private func styleFieldDeclaration(field StyleField) Style? {
    switch field {
      case StyleField.Width { return Style{ Width: 7 } }
      case StyleField.Height { return Style{ Height: 7 } }
      case StyleField.MinWidth { return Style{ MinWidth: 7 } }
      case StyleField.MinHeight { return Style{ MinHeight: 7 } }
      case StyleField.MaxWidth { return Style{ MaxWidth: 7 } }
      case StyleField.MaxHeight { return Style{ MaxHeight: 7 } }
      case StyleField.AspectRatio { return Style{ AspectRatio: 2 } }
      case StyleField.Padding { return Style{ Padding: 7 } }
      case StyleField.PaddingLeft { return Style{ Padding: Edges{ Left: 7 } } }
      case StyleField.PaddingTop { return Style{ Padding: Edges{ Top: 7 } } }
      case StyleField.PaddingRight { return Style{ Padding: Edges{ Right: 7 } } }
      case StyleField.PaddingBottom { return Style{ Padding: Edges{ Bottom: 7 } } }
      case StyleField.Margin { return Style{ Margin: 7 } }
      case StyleField.MarginLeft { return Style{ Margin: Edges{ Left: 7 } } }
      case StyleField.MarginTop { return Style{ Margin: Edges{ Top: 7 } } }
      case StyleField.MarginRight { return Style{ Margin: Edges{ Right: 7 } } }
      case StyleField.MarginBottom { return Style{ Margin: Edges{ Bottom: 7 } } }
      case StyleField.Gap { return Style{ Gap: 7 } }
      case StyleField.RowGap { return Style{ RowGap: 7 } }
      case StyleField.ColumnGap { return Style{ ColumnGap: 7 } }
      case StyleField.FlexDirection { return Style{ FlexDirection: FlexDirection.Row } }
      case StyleField.FlexWrap { return Style{ FlexWrap: FlexWrap.Wrap } }
      case StyleField.JustifyContent { return Style{ JustifyContent: JustifyContent.Center } }
      case StyleField.AlignItems { return Style{ AlignItems: AlignItems.Center } }
      case StyleField.AlignSelf { return Style{ AlignSelf: AlignSelf.Center } }
      case StyleField.AlignContent { return Style{ AlignContent: AlignContent.Center } }
      case StyleField.FlexGrow { return Style{ FlexGrow: 2 } }
      case StyleField.FlexShrink { return Style{ FlexShrink: 2 } }
      case StyleField.FlexBasis { return Style{ FlexBasis: 7 } }
      case StyleField.Position { return Style{ Position: PositionType.Absolute } }
      case StyleField.Left { return Style{ Left: 7 } }
      case StyleField.Top { return Style{ Top: 7 } }
      case StyleField.Right { return Style{ Right: 7 } }
      case StyleField.Bottom { return Style{ Bottom: 7 } }
      case StyleField.Display { return Style{ Display: Display.None } }
      case StyleField.OverflowX { return Style{ OverflowX: Overflow.Scroll } }
      case StyleField.OverflowY { return Style{ OverflowY: Overflow.Scroll } }
      case StyleField.BackgroundColor { return Style{ BackgroundColor: Color.White } }
      case StyleField.BorderRadius { return Style{ BorderRadius: 7 } }
      case StyleField.BorderTopLeftRadius { return Style{ BorderTopLeftRadius: 7 } }
      case StyleField.BorderTopRightRadius { return Style{ BorderTopRightRadius: 7 } }
      case StyleField.BorderBottomLeftRadius { return Style{ BorderBottomLeftRadius: 7 } }
      case StyleField.BorderBottomRightRadius { return Style{ BorderBottomRightRadius: 7 } }
      case StyleField.BorderLeftWidth { return Style{ BorderWidth: Edges{Left: 7} } }
      case StyleField.BorderTopWidth { return Style{ BorderWidth: Edges{Top: 7} } }
      case StyleField.BorderRightWidth { return Style{ BorderWidth: Edges{Right: 7} } }
      case StyleField.BorderBottomWidth { return Style{ BorderWidth: Edges{Bottom: 7} } }
      case StyleField.BorderLeftColor { return Style{ BorderColor: Edges[Color]{Left: Color.White} } }
      case StyleField.BorderTopColor { return Style{ BorderColor: Edges[Color]{Top: Color.White} } }
      case StyleField.BorderRightColor { return Style{ BorderColor: Edges[Color]{Right: Color.White} } }
      case StyleField.BorderBottomColor { return Style{ BorderColor: Edges[Color]{Bottom: Color.White} } }
      case StyleField.Opacity { return Style{ Opacity: 0.5 } }
      case StyleField.BoxShadows {
        return Style{ BoxShadow: BoxShadow{ OffsetX: 7, Color: Color.White } }
      }
      case StyleField.Color { return Style{ Color: Color.White } }
      case StyleField.FontFamily { return Style{ FontFamily: "style-field-contract" } }
      case StyleField.FontSize { return Style{ FontSize: 7 } }
      case StyleField.FontStyle { return Style{ FontStyle: FontStyle.Italic } }
      case StyleField.FontWeight { return Style{ FontWeight: 500 } }
      case StyleField.LetterSpacing { return Style{ LetterSpacing: 7 } }
      case StyleField.LineHeight { return Style{ LineHeight: 2 } }
      case StyleField.TextAlign { return Style{ TextAlign: TextAlign.Center } }
      case StyleField.BackgroundGradient {
        return Style{ BackgroundGradient: LinearGradient(Color.Black, Color.White) }
      }
      case StyleField.Cursor { return Style{ Cursor: Cursor.Pointer } }
      case StyleField.ZIndex { return Style{ ZIndex: 2 } }
      case StyleField.TextWrap { return Style{ TextWrap: TextWrap.NoWrap } }
      case StyleField.TextTrimming { return Style{ TextTrimming: TextTrimming.Ellipsis } }
      case StyleField.TextTransform { return Style{ TextTransform: TextTransform.Uppercase } }
      case StyleField.OutlineWidth { return Style{ OutlineWidth: 7 } }
      case StyleField.OutlineColor { return Style{ OutlineColor: Color.White } }
      case StyleField.OutlineOffset { return Style{ OutlineOffset: 7 } }
      case StyleField.Visibility { return Style{ Visibility: Visibility.Hidden } }
      case StyleField.TextDecoration { return Style{ TextDecoration: TextDecoration.Underline } }
      case StyleField.TransformTranslateX {
        return Style{ Transform: PanelTransform{ TranslateX: 7 } }
      }
      case StyleField.TransformTranslateY {
        return Style{ Transform: PanelTransform{ TranslateY: 7 } }
      }
      case StyleField.TransformRotate { return Style{ Transform: PanelTransform{ Rotate: 7 } } }
      case StyleField.TransformScale { return Style{ Transform: PanelTransform{ Scale: 2 } } }
      case StyleField.TransformOriginX { return Style{ TransformOriginX: 7 } }
      case StyleField.TransformOriginY { return Style{ TransformOriginY: 7 } }
      case StyleField.TextShadows {
        return Style{ TextShadow: TextShadow{ OffsetX: 7, Color: Color.White } }
      }
      case StyleField.ShapeStrokeWidth { return Style{ BorderWidth: 7 } }
      case StyleField.ShapeStrokeColor { return Style{ BorderColor: Color.White } }
      case StyleField.TextMaxLines { return Style{ TextMaxLines: 2 } }
      case StyleField.TextStrokeWidth { return Style{ TextStrokeWidth: 7 } }
      case StyleField.TextStrokeColor { return Style{ TextStrokeColor: Color.White } }
      case StyleField.Direction { return Style{ Direction: Direction.RightToLeft } }
      case StyleField.Language { return Style{ Language: "sr" } }
      case StyleField.MarginStart { return Style{ MarginStart: 7 } }
      case StyleField.MarginEnd { return Style{ MarginEnd: 7 } }
      case StyleField.PaddingStart { return Style{ PaddingStart: 7 } }
      case StyleField.PaddingEnd { return Style{ PaddingEnd: 7 } }
      case StyleField.Start { return Style{ Start: 7 } }
      case StyleField.End { return Style{ End: 7 } }
      case StyleField.BorderStartWidth { return Style{ BorderStartWidth: 7 } }
      case StyleField.BorderEndWidth { return Style{ BorderEndWidth: 7 } }
      case StyleField.BorderStartColor { return Style{ BorderStartColor: Color.White } }
      case StyleField.BorderEndColor { return Style{ BorderEndColor: Color.White } }
      case StyleField.BackgroundImageFit { return Style{ BackgroundImageFit: ImageFit.Fill } }
      case StyleField.ClipPath { return Style{ ClipPath: styleFieldContractPath() } }
      case StyleField.ClipPathFillRule {
        return Style{ ClipPathFillRule: FillRule.EvenOdd }
      }
      case StyleField.ClipPathFit { return Style{ ClipPathFit: ShapeFit.Cover } }
      case StyleField.BorderStyle { return Style{ BorderStyle: BorderStyle.Dashed } }
      case StyleField.BlendMode { return Style{ BlendMode: BlendMode.Multiply } }
      case StyleField.TransformScaleX { return Style{ Transform: PanelTransform{ ScaleX: 2 } } }
      case StyleField.TransformScaleY { return Style{ Transform: PanelTransform{ ScaleY: 2 } } }
      case StyleField.TransformSkewX { return Style{ Transform: PanelTransform{ SkewX: 7 } } }
      case StyleField.TransformSkewY { return Style{ Transform: PanelTransform{ SkewY: 7 } } }
      case StyleField.BackgroundImageSource { return Style{ BackgroundImageSource: nil } }
      case StyleField.ShaderEffect {
        return Style{ ShaderEffect: ShaderEffect(ShaderEffectProgram([]uint8{
          71, 69, 70, 70, 1, 0, 0, 0,
          86, 83, 80, 86, 20, 0, 0, 0,
          3, 2, 35, 7, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0,
        })) }
      }
      case StyleField.ScrollbarVisibilityX {
        return Style{ ScrollbarVisibilityX: ScrollbarVisibility.Always }
      }
      case StyleField.ScrollbarVisibilityY {
        return Style{ ScrollbarVisibilityY: ScrollbarVisibility.Always }
      }
      case StyleField.ScrollbarX {
        return Style{ ScrollbarX: Scrollbar{ Thumb: Container{} } }
      }
      case StyleField.ScrollbarY {
        return Style{ ScrollbarY: Scrollbar{ Thumb: Container{} } }
      }
      default { return nil }
    }
  }

  private func styleFieldContractPath() VectorPath -> PathBuilder().MoveTo(0.0, 0.0).LineTo(1.0, 0.0).LineTo(1.0, 1.0).Close().Build()

  private func near(a float64, b float64) bool {
    let d = a - b
    return (d < 0.0 ? -d : d) < 0.0001
  }

  private func sameColor(left Color, right Color) bool -> left.R == right.R && left.G == right.G && left.B == right.B && left.A == right.A
}

internal class WindowColorPairCell : Cell {
  internal let Target ElementHandle = ElementHandle{}
  internal var Builds int32
  internal var Explicit bool
  internal var Replace bool
  internal var FailNext bool

  override func Build() Blob {
    Builds++
    if FailNext {
      FailNext = false
      throw InvalidOperationException("Window color build failure")
    }
    if Replace { return Text{Content: "replacement"} }
    return Container() {
      .Handle: Target, .Width: Percent(100),
      .BasedOn: Explicit ? Style{Color: Color.Rgb(0, 255, 0)} : nil,
      Text{Content: "plain"},
      Portal(){Text{Content: "portal"}},
      Text{Content: "authored", Color: Color.Rgb(255, 0, 0)},
    }
  }
}

internal class MetricShaderEffectCell : Cell {
  internal let Target ElementHandle
  private let effect ShaderEffect

  init(value ShaderEffect) {
    Target = ElementHandle{}
    effect = value
  }

  override func Build() Blob -> Container{
    Handle: Target,
    Width: 100,
    Height: 60,
    ShaderEffect: effect,
  }
}

