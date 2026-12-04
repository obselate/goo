package Goo

import System
import System.Collections.Generic

internal data struct VectorAnimationValue {
  internal var A float32
  internal var B float32
  internal var C float32
  internal var D float32
  internal var E float32
  internal var F float32
}

internal data struct VectorAnimationState {
  internal var Value VectorAnimationValue
  internal var Initialized bool
}

private sealed class VectorMorphState {
  internal let Path VectorPath
  internal let Quadratics []PathQuadratic
  internal let Contours []PathContour
  internal let CurveCount int32
  internal let ContourCount int32

  internal init(path VectorPath) {
    guard let owner = path.NormalizedOwner else {
      throw InvalidOperationException("Morph path is not mutable")
    }
    Path = path
    CurveCount = owner.QuadraticCount
    ContourCount = owner.ContourCount
    Quadratics = [CurveCount]PathQuadratic
    Contours = [ContourCount]PathContour
    if CurveCount > 0 { Array.Copy(owner.Quadratics, Quadratics, CurveCount) }
    if ContourCount > 0 { Array.Copy(owner.Contours, Contours, ContourCount) }
  }
}

internal sealed class VectorAnimationPlayer : MotionParticle {
  private let ownerCell Cell?
  private let ownerNode Node?
  private let invalidated Action[ReconcileEffects]?
  private let asset VectorAsset
  private let nodeHandles []ElementHandle?
  private let shapeHandles []ElementHandle?
  private let nodes []Node?
  private let shapes []Node?
  private let transforms []VectorAnimationState
  private let opacities []VectorAnimationState
  private let paints []VectorAnimationState
  private let strokeValues []VectorAnimationState
  private let dynamicDashes []DashPattern?
  private let paintFillTargets []List[int32]?
  private let paintStrokeTargets []List[int32]?
  private let strokeTargets []List[int32]?
  private let morphStates []VectorMorphState?
  private let transformNodes List[int32]
  private let opacityNodes List[int32]
  private let morphNodes List[int32]
  private let activePaints List[int32]
  private let activeStrokes List[int32]
  private let activeTracks List[int32]
  private var boundRoot Node?
  private var playing bool = true
  private var started bool
  private var startTime float64
  private var pausedElapsed float64
  private var disposed bool

  internal init(owner Cell, asset VectorAsset, handles VectorAssetRenderHandles) {
    ownerCell = owner
    ownerNode = nil
    invalidated = nil
    this.asset = asset
    nodeHandles = handles.Nodes
    shapeHandles = handles.Shapes
    nodes = [asset.NodeCount]Node?
    shapes = [asset.NodeCount]Node?
    transforms = [asset.NodeCount]VectorAnimationState
    opacities = [asset.NodeCount]VectorAnimationState
    paints = [asset.PlaybackPaintCount]VectorAnimationState
    strokeValues = [asset.PlaybackStrokeCount]VectorAnimationState
    dynamicDashes = [asset.PlaybackStrokeCount]DashPattern?
    paintFillTargets = [asset.PlaybackPaintCount]List[int32]?
    paintStrokeTargets = [asset.PlaybackPaintCount]List[int32]?
    strokeTargets = [asset.PlaybackStrokeCount]List[int32]?
    morphStates = [asset.NodeCount]VectorMorphState?
    transformNodes = List[int32]()
    opacityNodes = List[int32]()
    morphNodes = List[int32]()
    activePaints = List[int32]()
    activeStrokes = List[int32]()
    activeTracks = List[int32]()
    prepareReverseTargets()
    prepareDynamicDashes()
  }

  internal init(rootNode Node, asset VectorAsset, handles VectorAssetRenderHandles,
    invalidated Action[ReconcileEffects]?) {
      ownerCell = nil
      ownerNode = rootNode
      this.invalidated = invalidated
      this.asset = asset
      nodeHandles = handles.Nodes
      shapeHandles = handles.Shapes
      nodes = [asset.NodeCount]Node?
      shapes = [asset.NodeCount]Node?
      transforms = [asset.NodeCount]VectorAnimationState
      opacities = [asset.NodeCount]VectorAnimationState
      paints = [asset.PlaybackPaintCount]VectorAnimationState
      strokeValues = [asset.PlaybackStrokeCount]VectorAnimationState
      dynamicDashes = [asset.PlaybackStrokeCount]DashPattern?
      paintFillTargets = [asset.PlaybackPaintCount]List[int32]?
      paintStrokeTargets = [asset.PlaybackPaintCount]List[int32]?
      strokeTargets = [asset.PlaybackStrokeCount]List[int32]?
      morphStates = [asset.NodeCount]VectorMorphState?
      transformNodes = List[int32]()
      opacityNodes = List[int32]()
      morphNodes = List[int32]()
      activePaints = List[int32]()
      activeStrokes = List[int32]()
      activeTracks = List[int32]()
      prepareReverseTargets()
      prepareDynamicDashes()
    }

  internal func Configure(pump MotionPump?, nextPlaying bool) {
    if disposed { return }
    if playing != nextPlaying {
      if !nextPlaying {
        if started {
          if let currentPump = registrationPump ?? pump {
            pausedElapsed = playbackTime(currentPump.Now)
          }
        }
        playing = false
        registrationPump?.Deregister(this)
        return
      }
      playing = true
      if started {
        if let nextPump = pump {
          let scale = Motion.TimeScale
          startTime = scale > 0.0 ? nextPump.Now - pausedElapsed / scale : nextPump.Now
        }
      }
    }
    if playing {
      if let target = pump {
        Bind(target)
      }
    }
  }

  internal override func Tick(now float64) bool {
    if disposed || !playing || registrationPump?.ReducedMotion == true {
      return false
    }
    let root = if let cell = ownerCell { cell.MountedNode() } else { ownerNode }
    guard let mounted = root else { return true }
    if mounted.Retired { return false }
    if boundRoot != mounted {
      if !bindMounted(mounted, now) { return true }
    }
    let elapsed = playbackTime(now)
    var changed = false
    for i in 0 ... transformNodes.Count {
      if applyTransform(transformNodes[i], elapsed) { changed = true }
    }
    for i in 0 ... opacityNodes.Count {
      if applyOpacity(opacityNodes[i], elapsed) { changed = true }
    }
    for i in 0 ... morphNodes.Count {
      if applyMorph(morphNodes[i], elapsed) { changed = true }
    }
    for i in 0 ... activePaints.Count {
      if applyPaint(activePaints[i], elapsed) { changed = true }
    }
    for i in 0 ... activeStrokes.Count {
      if applyStroke(activeStrokes[i], elapsed) { changed = true }
    }
    if changed {
      let effects = ReconcileEffects.Paint | ReconcileEffects.Rect | ReconcileEffects.Input
      if let cell = ownerCell { cell.InvalidateRetainedMotion(effects) }
      else { invalidated?(effects) }
    }
    return hasActiveTrack(now)
  }

  internal override func Dispose() {
    disposed = true
    boundRoot = nil
    registrationPump?.Deregister(this)
  }

  internal override func Bind(pump MotionPump) {
    if disposed || !playing || registrationPump == pump { return }
    registrationPump?.Deregister(this)
    pump.Register(this)
  }

  private func prepareReverseTargets() {
    for nodeIndex in 0 ... asset.NodeCount {
      let node = asset.PlayerNodeAt(nodeIndex)
      if node.HasTransformTrack {
        transformNodes.Add(nodeIndex)
        addActiveTrack(int32(node.TransformTrackIndex))
      }
      if node.HasOpacityTrack {
        opacityNodes.Add(nodeIndex)
        addActiveTrack(int32(node.OpacityTrackIndex))
      }
      if node.HasPaint {
        let paintIndex = int32(node.PaintIndex)
        paintFillTargets[paintIndex] ??= List[int32]()
        paintFillTargets[paintIndex]!!.Add(nodeIndex)
        let paint = asset.PlayerPaintAt(paintIndex)
        if paint.HasTrack && paint.Kind == VectorPaintKind.Solid {
          addActivePaint(paintIndex)
          addActiveTrack(int32(paint.TrackIndex))
        }
      }
      if node.HasStroke {
        let strokeIndex = int32(node.StrokeIndex)
        strokeTargets[strokeIndex] ??= List[int32]()
        strokeTargets[strokeIndex]!!.Add(nodeIndex)
        let stroke = asset.PlayerStrokeAt(strokeIndex)
        if stroke.HasPaint {
          let paintIndex = int32(stroke.PaintIndex)
          paintStrokeTargets[paintIndex] ??= List[int32]()
          paintStrokeTargets[paintIndex]!!.Add(nodeIndex)
          let paint = asset.PlayerPaintAt(paintIndex)
          if paint.HasTrack && paint.Kind == VectorPaintKind.Solid {
            addActivePaint(paintIndex)
            addActiveTrack(int32(paint.TrackIndex))
          }
        }
        if stroke.HasTrack {
          addActiveStroke(strokeIndex)
          addActiveTrack(int32(stroke.TrackIndex))
        }
      }
      if node.HasMorphTrack {
        morphStates[nodeIndex] = VectorMorphState(asset.PlayerMutablePathForNode(nodeIndex))
        morphNodes.Add(nodeIndex)
        addActiveTrack(int32(node.MorphTrackIndex))
      }
    }
  }

  private func addActivePaint(index int32) {
    if !activePaints.Contains(index) { activePaints.Add(index) }
  }

  private func addActiveStroke(index int32) {
    if !activeStrokes.Contains(index) { activeStrokes.Add(index) }
  }

  private func addActiveTrack(index int32) {
    if !activeTracks.Contains(index) { activeTracks.Add(index) }
  }

  private func prepareDynamicDashes() {
    for index in 0 ... asset.PlaybackStrokeCount {
      let stroke = asset.PlayerStrokeAt(index)
      if stroke.HasDashes && stroke.HasTrack {
        let track = asset.PlayerTrackAt(int32(stroke.TrackIndex))
        if track.Kind == VectorAnimationKind.Stroke {
          let intervals = [int32(stroke.DashCount)]float64
          for dashIndex in 0 ... intervals.Length {
            intervals[dashIndex] = float64(asset.PlayerDashValueAt(int32(stroke.DashStart) + dashIndex))
          }
          dynamicDashes[index] = DashPattern(intervals, float64(stroke.DashOffset))
        }
      }
    }
  }

  private func bindMounted(root Node, now float64) bool {
    for index in 0 ... asset.NodeCount {
      if let handle = nodeHandles[index] {
        guard let node = handle.AttachedNode() else { return false }
        nodes[index] = node
      } else {
        nodes[index] = nil
      }
      if let handle = shapeHandles[index] {
        guard let shape = handle.AttachedNode() else { return false }
        shapes[index] = shape
      } else {
        shapes[index] = nil
      }
      if let state = morphStates[index] {
        if let shape = shapes[index] { shape.ShapePath = state.Path }
      }
    }
    clearStates()
    boundRoot = root
    startTime = now
    pausedElapsed = 0.0
    started = true
    for index in 0 ... asset.PlaybackStrokeCount {
      if let pattern = dynamicDashes[index], let targets = strokeTargets[index] {
        for i in 0 ... targets.Count {
          if let node = shapes[targets[i]] { node.Dashes = pattern }
        }
      }
    }
    return true
  }

  private func clearStates() {
    for i in 0 ... transforms.Length {
      transforms[i].Initialized = false
      opacities[i].Initialized = false
    }
    for i in 0 ... paints.Length { paints[i].Initialized = false }
    for i in 0 ... strokeValues.Length { strokeValues[i].Initialized = false }
  }

  private func playbackTime(now float64) float64 {
    if !started {
      startTime = now
      started = true
    }
    let elapsed = (now - startTime) * Motion.TimeScale
    return elapsed > 0.0 ? elapsed : 0.0
  }

  private func hasActiveTrack(now float64) bool {
    let elapsed = playbackTime(now)
    if Motion.TimeScale <= 0.0 { return false }
    for i in 0 ... activeTracks.Count {
      let track = asset.PlayerTrackAt(activeTracks[i])
      if track.KeyframeCount != 0u
        && ((track.Flags & VectorAnimationFlags.Loop) != 0u || elapsed < float64(track.Duration)) {
        return true
      }
    }
    return false
  }

  private func applyTransform(index int32, elapsed float64) bool {
    guard let node = nodes[index] else { return false }
    let source = asset.PlayerNodeAt(index)
    if !source.HasTransformTrack { return false }
    var value VectorAnimationValue
    if !evaluate(int32(source.TransformTrackIndex), elapsed, false, out value) { return false }
    if transforms[index].Initialized && samePlaybackValue(transforms[index].Value, value) { return false }
    transforms[index].Value = value
    transforms[index].Initialized = true
    applyMatrix(node, value)
    return true
  }

  private func applyOpacity(index int32, elapsed float64) bool {
    guard let node = nodes[index] else { return false }
    let source = asset.PlayerNodeAt(index)
    if !source.HasOpacityTrack { return false }
    var value VectorAnimationValue
    if !evaluate(int32(source.OpacityTrackIndex), elapsed, false, out value) { return false }
    if opacities[index].Initialized && samePlaybackValue(opacities[index].Value, value) { return false }
    opacities[index].Value = value
    opacities[index].Initialized = true
    let opacity = clamp01(value.A)
    if node.Opacity == opacity { return false }
    node.Opacity = opacity
    node.BumpScenePaintVersion()
    return true
  }

  private func applyMorph(index int32, elapsed float64) bool {
    guard let state = morphStates[index] else { return false }
    let source = asset.PlayerNodeAt(index)
    if !source.HasMorphTrack { return false }
    let track = asset.PlayerTrackAt(int32(source.MorphTrackIndex))
    if track.Kind != VectorAnimationKind.Morph || track.KeyframeCount == 0u { return false }
    let time = trackTime(track, elapsed, float64(track.Duration))
    let start = int32(track.KeyframeStart)
    let count = int32(track.KeyframeCount)
    var firstIndex = count - 1
    var secondIndex = count - 1
    var progress = 0.0F
    for segment in 0 ... count - 1 {
      let first = asset.PlayerKeyframeAt(start + segment)
      let second = asset.PlayerKeyframeAt(start + segment + 1)
      if time < float64(second.Time) {
        firstIndex = segment
        secondIndex = segment + 1
        let span = float64(second.Time - first.Time)
        let rawProgress = span <= 0.0 ? 1.0 : (time - float64(first.Time)) / span
        progress = easeProgress(first, clamp01(float32(rawProgress)))
        break
      }
    }
    let first = asset.PlayerKeyframeAt(start + firstIndex)
    let second = asset.PlayerKeyframeAt(start + secondIndex)
    for curveIndex in 0 ... state.CurveCount {
      let fc = asset.PlayerMorphCurveAt(int32(first.TargetCurveStart) + curveIndex)
      let sc = asset.PlayerMorphCurveAt(int32(second.TargetCurveStart) + curveIndex)
      state.Quadratics[curveIndex] = PathQuadratic{
        X0: fc.X0 + (sc.X0 - fc.X0) * progress,
        Y0: fc.Y0 + (sc.Y0 - fc.Y0) * progress,
        CX: fc.CX + (sc.CX - fc.CX) * progress,
        CY: fc.CY + (sc.CY - fc.CY) * progress,
        X1: fc.X1 + (sc.X1 - fc.X1) * progress,
        Y1: fc.Y1 + (sc.Y1 - fc.Y1) * progress,
      }
    }
    let changed = state.Path.UpdateNormalized(state.Quadratics, state.CurveCount, state.Contours, state.ContourCount)
    if changed { shapes[index]?.BumpScenePaintVersion() }
    return changed
  }

  private func applyPaint(index int32, elapsed float64) bool {
    let paint = asset.PlayerPaintAt(index)
    if !paint.HasTrack || paint.Kind != VectorPaintKind.Solid { return false }
    var value VectorAnimationValue
    if !evaluate(int32(paint.TrackIndex), elapsed, false, out value) { return false }
    if paints[index].Initialized && samePlaybackValue(paints[index].Value, value) { return false }
    paints[index].Value = value
    paints[index].Initialized = true
    let color = Color.FromNormalized(clamp01(value.A), clamp01(value.B), clamp01(value.C), clamp01(value.D))
    var changed = false
    if let targets = paintFillTargets[index] {
      for i in 0 ... targets.Count {
        if let target = shapes[targets[i]] && !target.ShapeFillColor.ContentEquals(color) {
          target.ShapeFillColor = color
          target.BumpScenePaintVersion()
          changed = true
        }
      }
    }
    if let targets = paintStrokeTargets[index] {
      for i in 0 ... targets.Count {
        if let target = shapes[targets[i]] && !target.ShapeStrokeColor.ContentEquals(color) {
          target.ShapeStrokeColor = color
          target.BumpScenePaintVersion()
          changed = true
        }
      }
    }
    return changed
  }

  private func applyStroke(index int32, elapsed float64) bool {
    let stroke = asset.PlayerStrokeAt(index)
    if !stroke.HasTrack { return false }
    var value VectorAnimationValue
    if !evaluate(int32(stroke.TrackIndex), elapsed, true, out value) { return false }
    if strokeValues[index].Initialized && samePlaybackValue(strokeValues[index].Value, value) { return false }
    strokeValues[index].Value = value
    strokeValues[index].Initialized = true
    var changed = false
    let width = value.A < 0.0F ? 0.0F : value.A
    let miter = value.B < 0.0F ? 0.0F : value.B
    let cap = StrokeCap(clampOrdinal(value.C, 0, 2))
    let join = StrokeJoin(clampOrdinal(value.D, 0, 2))
    if let dashes = dynamicDashes[index] && dashes.Offset != float64(value.E) {
      dashes.SetOffset(float64(value.E))
      changed = true
    }
    let dashesChanged = changed
    if let targets = strokeTargets[index] {
      for i in 0 ... targets.Count {
        if let node = shapes[targets[i]] {
          var nodeChanged = dashesChanged
          if node.ShapeStrokeWidth.Value != width {
            node.ShapeStrokeWidth = Length{ Unit: LengthUnit.Px, Value: width }
            nodeChanged = true
          }
          if node.MiterLimit != float64(miter) {
            node.MiterLimit = float64(miter)
            nodeChanged = true
          }
          if node.ShapeStrokeCap != cap {
            node.ShapeStrokeCap = cap
            nodeChanged = true
          }
          if node.ShapeStrokeJoin != join {
            node.ShapeStrokeJoin = join
            nodeChanged = true
          }
          if nodeChanged {
            node.BumpScenePaintVersion()
            changed = true
          }
        }
      }
    }
    return changed
  }

  private func evaluate(index int32, elapsed float64, discrete bool,
    out result VectorAnimationValue) bool {
      result = VectorAnimationValue{}
      if index < 0 || index >= asset.PlaybackTrackCount { return false }
      let track = asset.PlayerTrackAt(index)
      if track.KeyframeCount == 0u { return false }
      let time = trackTime(track, elapsed, float64(track.Duration))
      let start = int32(track.KeyframeStart)
      let count = int32(track.KeyframeCount)
      for segment in 0 ... count - 1 {
        let first = asset.PlayerKeyframeAt(start + segment)
        let second = asset.PlayerKeyframeAt(start + segment + 1)
        if time < float64(second.Time) {
          let span = float64(second.Time - first.Time)
          let progress = span <= 0.0 ? 1.0 : (time - float64(first.Time)) / span
          let eased = easeProgress(first, clamp01(float32(progress)))
          result = VectorAnimationValue{
            A: first.A + (second.A - first.A) * eased,
            B: first.B + (second.B - first.B) * eased,
            C: discrete ? first.C : first.C + (second.C - first.C) * eased,
            D: discrete ? first.D : first.D + (second.D - first.D) * eased,
            E: first.E + (second.E - first.E) * eased,
            F: first.F + (second.F - first.F) * eased,
          }
          return true
        }
      }
      let last = asset.PlayerKeyframeAt(start + count - 1)
      result = VectorAnimationValue{ A: last.A, B: last.B, C: last.C, D: last.D, E: last.E, F: last.F }
      return true
    }

  private func trackTime(track VectorAnimationTrack, elapsed float64, duration float64) float64 {
    if Motion.TimeScale <= 0.0 { return duration }
    if duration <= 0.0 || elapsed <= duration { return elapsed <= 0.0 ? 0.0 : elapsed }
    if (track.Flags & VectorAnimationFlags.Loop) == 0u { return duration }
    let phase = elapsed - Math.Floor(elapsed / duration) * duration
    return phase < 0.0 ? 0.0 : phase
  }

  private func easeProgress(keyframe VectorAnimationKeyframe, progress float32) float32 -> switch keyframe.Easing {
    case VectorEasingKind.Step: 0.0F
    case VectorEasingKind.Cubic: cubic(keyframe.ControlA, keyframe.ControlB, keyframe.ControlC, keyframe.ControlD, progress)
    case _: progress
  }

  private func cubic(x1 float32, y1 float32, x2 float32, y2 float32, x float32) float32 {
    var t = x
    for _ in 0 ... 5 {
      let current = cubicValue(t, x1, x2) - x
      let derivative = cubicDerivative(t, x1, x2)
      if MathF.Abs(derivative) < 0.000001F { break }
      t = clamp01(t - current / derivative)
    }
    var low = 0.0F
    var high = 1.0F
    for _ in 0 ... 8 {
      if cubicValue(t, x1, x2) < x { low = t } else { high = t }
      t = (low + high) * 0.5F
    }
    return clamp01(cubicValue(t, y1, y2))
  }

  private func cubicValue(t float32, p1 float32, p2 float32) float32 {
    let inv = 1.0F - t
    return 3.0F * inv * inv * t * p1 + 3.0F * inv * t * t * p2 + t * t * t
  }

  private func cubicDerivative(t float32, p1 float32, p2 float32) float32 {
    let inv = 1.0F - t
    return 3.0F * inv * inv * p1 + 6.0F * inv * t * (p2 - p1) + 3.0F * t * t * (1.0F - p2)
  }

  private func applyMatrix(node Node, value VectorAnimationValue) {
    let transform = VectorAssetAnimation.MatrixTransform(value.A, value.B, value.C, value.D, value.E, value.F)
    Transforming.SetTranslateX(node, transform.TranslateX)
    Transforming.SetTranslateY(node, transform.TranslateY)
    Transforming.SetRotate(node, float32(transform.Rotate))
    Transforming.SetScale(node, float32(transform.Scale))
    Transforming.SetScaleX(node, float32(transform.ScaleX))
    Transforming.SetScaleY(node, float32(transform.ScaleY))
    Transforming.SetSkewX(node, float32(transform.SkewX))
    Transforming.SetSkewY(node, float32(transform.SkewY))
    node.BumpScenePaintVersion()
  }

  private func samePlaybackValue(left VectorAnimationValue, right VectorAnimationValue) bool ->
    left.A == right.A && left.B == right.B && left.C == right.C
      && left.D == right.D && left.E == right.E && left.F == right.F

  private func clamp01(value float32) float32 ->
    if value <= 0.0F { 0.0F } else if value >= 1.0F { 1.0F } else { value }

  private func clampOrdinal(value float32, minimum int32, maximum int32) int32 {
    let rounded = int32(value + 0.5F)
    return if rounded < minimum { minimum } else if rounded > maximum { maximum } else { rounded }
  }
}
