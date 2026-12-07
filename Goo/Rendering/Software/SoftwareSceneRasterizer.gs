package Goo

import System
import System.Collections.Generic
import System.Diagnostics
import System.Numerics
import System.Runtime.ExceptionServices
import System.Runtime.InteropServices
import System.Threading

internal sealed partial class SoftwareSceneRasterizer : IDisposable {
  private const ParallelMinPixels int32 = 307200
  private const MaxWorkers int32 = 8
  private const MinParallelGlyphCount int32 = 8
  private let primary SoftwareRasterBand = SoftwareRasterBand()
  private let text SoftwarePreparedText = SoftwarePreparedText()
  private let paths SoftwarePreparedPaths = SoftwarePreparedPaths()
  private let maskBuilder SoftwarePathMaskBuilder = SoftwarePathMaskBuilder()
  private let workers List[SoftwareRasterWorker] = List[SoftwareRasterWorker]()
  private var workerCount int32 = Math.Clamp(Environment.ProcessorCount - 1, 1, MaxWorkers)
  private var disposed bool

  internal init() { }

  internal prop WorkerCount int32 {
    get -> workerCount
    set {
      if value < 1 || value > MaxWorkers { throw ArgumentOutOfRangeException("value") }
      workerCount = value
    }
  }

  internal prop SkippedDraws int32 { get -> primary.SkippedDraws }
  internal prop RasterRegion VulkanDamageRegion { get; private set; }

  internal func SkippedCount(kind SceneDrawKind) int32 -> primary.SkippedCount(kind)

  /// Clears and paints only the intersecting pixel region.
  internal func Rasterize(frame SceneFrame, textScene VulkanTextScene, atlases VulkanTextAtlasSet, textScale Vector2,
    pixels SoftwarePixelBuffer, width int32, height int32, region VulkanDamageRegion, images SoftwareImageScene? = nil) {
    ObjectDisposedException.ThrowIf(disposed, this)
    let left = Math.Max(region.X, 0)
    let top = Math.Max(region.Y, 0)
    let right = Math.Min(region.Right, width)
    let bottom = Math.Min(region.Bottom, height)
    if right <= left || bottom <= top {
      RasterRegion = VulkanDamageRegion{}
      primary.ClearSkipped()
      return
    }

    var damage = VulkanDamageRegion{X: left, Y: top, Width: right - left, Height: bottom - top}
    let work = ReplayRegion(frame, width, height, damage)
    RasterRegion = work
    text.Prepare(frame, textScene, atlases, textScale, work)
    let preparationWorkers = text.PendingCount >= MinParallelGlyphCount
      ? Math.Clamp(text.PendingCount - 1, 0, workerCount - 1) : 0
    while workers.Count < preparationWorkers { workers.Add(SoftwareRasterWorker()) }
    for index in 0 ... preparationWorkers { workers[index].StartText(text) }
    var completed = false
    try {
      try {
        paths.Prepare(frame, textScale, width, height, work)
        if text.PendingCount != 0 { text.GenerateMasks() }
      } finally {
        for index in 0 ... preparationWorkers { workers[index].Wait() }
      }
      for index in 0 ... preparationWorkers { workers[index].ThrowIfFailed() }
      if text.PendingCount != 0 { text.PublishMasks() }
      BuildPathMasks()
      completed = true
    } finally { paths.FinishMasks(completed) }
    PrepareShadows(frame)
    if frame.LayerCount != 0 || frame.BackdropBlurCount != 0 {
      RasterizeLayers(frame, textScale, pixels, width, height, damage, work, images)
      return
    }
    let bands = if int64(damage.Width) * damage.Height >= ParallelMinPixels { Math.Min(workerCount, damage.Height) }
      else { 1 }
    if bands == 1 {
      primary.Prepare(frame, text, paths, shadows, width, height, damage, images)
      RasterizePrimary(pixels)
      return
    }

    while workers.Count < bands - 1 { workers.Add(SoftwareRasterWorker()) }
    let weighted = frame.ShadowCount != 0 || frame.TransformCount != 0
    if weighted { PartitionLayerRows(frame, damage, bands) }
    else { balancedBandCount = 0 }
    var y = top
    for index in 0 ... bands {
      let next = weighted ? layerBandRows[index + 1] : top + int32(int64(bottom - top) * (index + 1) / bands)
      damage.Y = y
      damage.Height = next - y
      let band = index == bands - 1 ? primary : workers[index].Band
      band.Prepare(frame, text, paths, shadows, width, height, damage, images, weighted)
      y = next
    }

    RunBands(pixels, bands)
  }

  private func RasterizePrimary(pixels SoftwarePixelBuffer) {
    if let words = pixels.Words {
      primary.Rasterize(words.AsSpan(0, pixels.Length))
    } else if let bytes = pixels.Bytes {
      primary.Rasterize(MemoryMarshal.Cast[uint8, uint32](bytes.AsSpan(0, pixels.Length * 4)))
    }
  }

  private func BuildPathMasks() {
    if !paths.HasWork { return }
    let parallel = paths.ParallelWork ? workerCount - 1 : 0
    while workers.Count < parallel { workers.Add(SoftwareRasterWorker()) }
    for index in 0 ... parallel { workers[index].StartMasks(paths) }
    try { paths.BuildMasks(maskBuilder) }
    finally { for index in 0 ... parallel { workers[index].Wait() } }
    for index in 0 ... parallel { workers[index].ThrowIfFailed() }
  }

  private func RunBands(pixels SoftwarePixelBuffer, bands int32) {
    if bands == 1 {
      RasterizePrimary(pixels)
      return
    }
    for index in 0 ... (bands - 1) { workers[index].Start(pixels) }
    try { RasterizePrimary(pixels) }
    finally { for index in 0 ... (bands - 1) { workers[index].Wait() } }
    for index in 0 ... (bands - 1) { workers[index].ThrowIfFailed() }
  }

  internal func TrimCaches() {
    layerBuffers.Clear()
    backdropBlur?.ClearCache()
    shadows.Clear()
    text.ClearCache()
    paths.ClearCache()
    maskBuilder.TrimScratch()
    for worker in workers { worker.TrimScratch() }
  }

  public func Dispose() {
    if disposed { return }
    disposed = true
    for worker in workers { worker.Dispose() }
    TrimCaches()
  }
}

private sealed class SoftwareRasterWorker : IDisposable {
  internal let Band SoftwareRasterBand = SoftwareRasterBand()
  private let maskBuilder SoftwarePathMaskBuilder = SoftwarePathMaskBuilder()
  private let ready AutoResetEvent = AutoResetEvent(false)
  private let finished AutoResetEvent = AutoResetEvent(false)
  private let thread Thread
  private var stopping bool
  private var buffer SoftwarePixelBuffer
  private var failure Exception?
  private var preparation SoftwarePreparedText?
  private var masks SoftwarePreparedPaths?

  internal init() {
    thread = Thread(() -> { Run() })
    thread.IsBackground = true
    thread.Start()
  }

  internal func StartText(text SoftwarePreparedText) {
    preparation = text
    failure = nil
    ready.Set()
  }

  internal func Start(buffer SoftwarePixelBuffer) {
    this.buffer = buffer
    failure = nil
    ready.Set()
  }

  internal func StartMasks(paths SoftwarePreparedPaths) {
    masks = paths
    failure = nil
    ready.Set()
  }

  internal func Wait() { finished.WaitOne() }

  internal func ThrowIfFailed() {
    if let error = failure { ExceptionDispatchInfo.Capture(error).Throw() }
  }

  internal func TrimScratch() { maskBuilder.TrimScratch() }

  private func Run() {
    while ready.WaitOne() && !stopping {
      try {
        if let text = preparation { text.GenerateMasks() }
        else if let paths = masks { paths.BuildMasks(maskBuilder) }
        else if let words = buffer.Words { Band.Rasterize(words.AsSpan(0, buffer.Length)) }
        else if let bytes = buffer.Bytes {
          Band.Rasterize(MemoryMarshal.Cast[uint8, uint32](bytes.AsSpan(0, buffer.Length * 4)))
        }
      }
      catch (error Exception) { failure = error }
      finally {
        preparation = nil
        masks = nil
        buffer = SoftwarePixelBuffer{}
        finished.Set()
      }
    }
  }

  public func Dispose() {
    stopping = true
    ready.Set()
    thread.Join()
    ready.Dispose()
    finished.Dispose()
  }
}

private sealed partial class SoftwareRasterBand {
  private var frame SceneFrame
  private var text SoftwarePreparedText
  private var width int32
  private var height int32
  private var damage VulkanDamageRegion
  private var stopColors []Vector4 = Array.Empty[Vector4]()
  private const InitialClipCapacity int32 = 24
  private var clipBoxes []SoftwareBox = [InitialClipCapacity]SoftwareBox
  private var clipRowStarts []int32 = [InitialClipCapacity]int32
  private var clipRowEnds []int32 = [InitialClipCapacity]int32
  private var clipIndices []int32 = Array.Empty[int32]()
  private var clipStack []int32 = Array.Empty[int32]()
  private let skipped []int32 = [int32(SceneDrawKind.BackdropBlur) + 1]int32
  private let shadowSamples []Vector3 = [16]Vector3
  private var clipDepth int32
  private var clipCount int32

  internal func ClearSkipped() { Array.Clear(skipped) }

  internal prop SkippedDraws int32 {
    get {
      var count = 0
      for index in 0 ... skipped.Length { count += skipped[index] }
      return count
    }
  }

  internal func SkippedCount(kind SceneDrawKind) int32 -> skipped[int32(kind)]

  shared {
    private func Shape(bounds ConservativeBounds, transform Matrix3x2, radii Vector4) SoftwareBox -> SoftwareBox{
      X: transform.M11 * bounds.X + transform.M31, Y: transform.M22 * bounds.Y + transform.M32,
      Width: bounds.Width, Height: bounds.Height, ScaleX: transform.M11, ScaleY: transform.M22, Radii: radii,
    }

    private func AxisAligned(transform Matrix3x2) bool -> transform.M12 == 0.0F && transform.M21 == 0.0F

    private func SnapWidth(value float32) float32 ->
      value > 0.0F ? MathF.Max(MathF.Round(value, MidpointRounding.AwayFromZero), 1.0F) : 0.0F

    private func CeilPixel(value float32) int32 -> int32(MathF.Ceiling(value - 0.5F))
    private func Fraction(value float32) float32 -> value - MathF.Floor(value)

    private func Pack(value float32, max float32) float32 -> float32(int32(Math.Clamp(value, 0.0F, 1.0F) * max + 0.5F)) / max

    private func ColorComponents(value uint32, opacity float32) Vector4 {
      let rgba = int32(value)
      let a = Math.Clamp(float32(rgba & 255) / 255.0F * opacity, 0.0F, 1.0F)
      return Vector4(Pack(float32((rgba >> 24) & 255) / 255.0F * a, 2047.0F),
        Pack(float32((rgba >> 16) & 255) / 255.0F * a, 2047.0F),
        Pack(float32((rgba >> 8) & 255) / 255.0F * a, 1023.0F), Pack(a, 1023.0F))
    }
  }

  internal var RasterTicks int64
  private var trackRasterTime bool

  internal func Prepare(frame SceneFrame, text SoftwarePreparedText, paths SoftwarePreparedPaths,
    shadows SoftwarePreparedShadows, width int32, height int32, damage VulkanDamageRegion, images SoftwareImageScene?,
    trackRasterTime bool = false) {
    this.frame = frame
    this.text = text
    this.images = images
    this.paths = paths
    SetShadowMasks(shadows, damage.Width)
    this.width = width
    this.height = height
    this.damage = damage
    this.trackRasterTime = trackRasterTime
    layerPass = false
    targetLeft = 0
    targetTop = 0
    targetWidth = width
    layerDither = Vector2.Zero
    if stopColors.Length < frame.GradientStopCount { stopColors = [frame.GradientStopCount]Vector4 }
    let clipCapacity = Math.Max(frame.ClipChainCount, frame.RectClipCount)
    if clipIndices.Length < clipCapacity { clipIndices = [clipCapacity]int32 }
    if clipStack.Length < frame.RectClipCount { clipStack = [frame.RectClipCount]int32 }
  }

  internal func Rasterize(pixels Span[uint32]) {
    let start = trackRasterTime ? Stopwatch.GetTimestamp() : 0L
    if layerPass { RasterizeLayerPass(pixels) }
    else {
      ClearSkipped()
      for y in damage.Y ... damage.Bottom { pixels.Slice(y * width + damage.X, damage.Width).Clear() }
      clipDepth = 0
      for index in 0 ... frame.DrawRefCount { ProcessDraw(pixels, frame.DrawRefs[index]) }
    }
    if trackRasterTime { RasterTicks = Stopwatch.GetTimestamp() - start }
  }

  private func ProcessDraw(pixels Span[uint32], draw DrawRef) {
    switch draw.Kind {
      case SceneDrawKind.Transform { return }
      case SceneDrawKind.RectClipBegin {
        clipStack[clipDepth] = draw.Index
        clipDepth++
        return
      }
      case SceneDrawKind.RectClipEnd {
        clipDepth--
        return
      }
      default { }
    }
    let textDraw = draw.Kind == SceneDrawKind.CachedTextSegment
    let chainId = textDraw ? (frame.CachedTextSegments[draw.Index].Segment?.ClipChainId ?? 0) : draw.ClipChainId
    if !SetupClips(chainId, out var visible) || (visible && !Draw(pixels, draw)) {
      skipped[int32(draw.Kind)]++
    }
  }

  private func ResolveTransform(index int32, out scroll Vector2) Matrix3x2 -> ResolveTransform(frame, index, out scroll)

  private func EnsureClipBoxCapacity(required int32) {
    if required <= clipBoxes.Length { return }
    let capacity = Math.Max(clipBoxes.Length * 2, required)
    Array.Resize(ref clipBoxes, capacity)
    Array.Resize(ref clipRowStarts, capacity)
    Array.Resize(ref clipRowEnds, capacity)
  }

  private func SetupClips(chainIndex int32, out visible bool) bool {
    clipCount = 0
    pathClipCount = 0
    visible = true
    var count = 0
    var chainCursor = chainIndex
    while chainCursor > 0 {
      let chain = frame.ClipChains[chainCursor]
      if (chain.Flags & uint32(SceneClipChainFlags.Zero)) != 0u || chain.MaskIndex < 0 {
        visible = false
        return true
      }
      clipIndices[count] = chain.MaskIndex
      count++
      chainCursor = chain.ParentIndex
    }
    while count > 0 {
      count--
      let mask = frame.ClipMasks[clipIndices[count]]
      if !mask.IsAnalytic {
        if !AddPathClip(clipIndices[count], out visible) { return false }
      } else if !AddClip(mask.Bounds, mask.TransformIndex, Vector4(mask.RadiusTopLeft, mask.RadiusTopRight,
        mask.RadiusBottomRight, mask.RadiusBottomLeft), clipIndices[count], false, mask.LinearMask, out visible) {
        return false
      }
      if !visible { return true }
    }
    var rect = clipDepth > 0 ? clipStack[clipDepth - 1] : -1
    count = 0
    while rect >= 0 {
      let record = frame.RectClips[rect]
      if record.Bounds.IsEmpty {
        visible = false
        return true
      }
      clipIndices[count] = rect
      count++
      rect = record.ParentIndex
    }
    while count > 0 {
      count--
      let record = frame.RectClips[clipIndices[count]]
      if !AddClip(record.Bounds, record.TransformIndex, Vector4.Zero, clipIndices[count], true, false, out visible) {
        return false
      }
      if !visible { return true }
    }
    return true
  }

  private func AddClip(bounds ConservativeBounds, index int32, radii Vector4, record int32, rect bool,
    linearMask bool, out visible bool) bool {
    let transform = ResolveTransform(index, out var scroll)
    if !AxisAligned(transform) { return AddTransformedClip(paths.AffineClip(record, rect), out visible) }
    var box = Shape(bounds, transform, linearMask ? Vector4.Max(radii, Vector4.Zero) : SoftwareBox.Normalize(bounds.Width, bounds.Height, radii))
    box.LinearMask = linearMask
    visible = !box.Empty
    EnsureClipBoxCapacity(clipCount + 1)
    clipBoxes[clipCount] = box
    clipCount++
    return true
  }

  private func Draw(pixels Span[uint32], draw DrawRef) bool {
    let index = draw.Index
    switch draw.Kind {
      case SceneDrawKind.SolidBox {
        let solid = frame.SolidBoxes[index]
        let transform = ResolveTransform(solid.TransformIndex, out var scroll)
        if !AxisAligned(transform) {
          return DrawTransformedSolid(pixels, solid.Bounds, transform, ColorComponents(solid.Color, solid.Opacity))
        }
        var box = Shape(solid.Bounds, transform, Vector4.Zero)
        if solid.SnapToPixels {
          let left = MathF.Round(box.Left)
          let top = MathF.Round(box.Top)
          box = SoftwareBox{ X: left, Y: top, Width: MathF.Round(box.Right) - left,
            Height: MathF.Round(box.Bottom) - top, ScaleX: 1.0F, ScaleY: 1.0F }
        }
        Paint(pixels, box, SoftwarePaint{ Color: ColorComponents(solid.Color, solid.Opacity) })
      }
      case SceneDrawKind.RoundedBox {
        let solid = frame.RoundedBoxes[index]
        let transform = ResolveTransform(solid.TransformIndex, out var scroll)
        if !AxisAligned(transform) { return DrawTransformedRounded(pixels, solid, transform) }
        let radii = Vector4(solid.RadiusTopLeft, solid.RadiusTopRight, solid.RadiusBottomRight, solid.RadiusBottomLeft)
        let box = Shape(solid.Bounds, transform, SoftwareBox.Normalize(solid.Bounds.Width, solid.Bounds.Height, radii))
        let insetX = SnapWidth(solid.OpaqueBorderWidth)
        let insetY = SnapWidth(solid.OpaqueBorderHeight)
        var paint = SoftwarePaint{ Color: ColorComponents(solid.Color, solid.Opacity), Expand: radii != Vector4.Zero }
        if insetX > 0.0F && insetY > 0.0F {
          paint.OpaqueBorder = true
          paint.Inner = box.Inset(insetX, insetY, insetX, insetY, box.Radii - Vector4(MathF.Max(insetX, insetY)))
        }
        Paint(pixels, box, paint)
      }
      case SceneDrawKind.PerEdgeBorder { return Border(pixels, frame.PerEdgeBorders[index]) }
      case SceneDrawKind.Shadow { return DrawShadow(pixels, index) }
      case SceneDrawKind.Underline { return DrawUnderline(pixels, frame.Underlines[index]) }
      case SceneDrawKind.LinearGradient {
        let gradient = frame.LinearGradients[index]
        let bounds = gradient.Bounds
        let w = MathF.Max(bounds.Width, 0.0001F)
        let h = MathF.Max(bounds.Height, 0.0001F)
        let origin = Vector2((gradient.StartX - bounds.X) / w, (gradient.StartY - bounds.Y) / h)
        let end = Vector2((gradient.EndX - bounds.X) / w, (gradient.EndY - bounds.Y) / h)
        return Gradient(pixels, bounds, gradient.TransformIndex,
          Vector4(gradient.RadiusTopLeft, gradient.RadiusTopRight, gradient.RadiusBottomRight, gradient.RadiusBottomLeft),
          origin, end - origin, gradient.StopStart, gradient.StopCount, gradient.Opacity, false)
      }
      case SceneDrawKind.RadialGradient {
        let gradient = frame.RadialGradients[index]
        let bounds = gradient.Bounds
        let w = MathF.Max(bounds.Width, 0.0001F)
        let h = MathF.Max(bounds.Height, 0.0001F)
        return Gradient(pixels, bounds, gradient.TransformIndex,
          Vector4(gradient.RadiusTopLeft, gradient.RadiusTopRight, gradient.RadiusBottomRight, gradient.RadiusBottomLeft),
          Vector2((gradient.CenterX - bounds.X) / w, (gradient.CenterY - bounds.Y) / h),
          Vector2(MathF.Max(gradient.RadiusX / w, 0.0001F), MathF.Max(gradient.RadiusY / h, 0.0001F)),
          gradient.StopStart, gradient.StopCount, gradient.Opacity, true)
      }
      case SceneDrawKind.CachedImage { return DrawImage(pixels, frame.CachedImages[index]) }
      case SceneDrawKind.CachedTextSegment { return DrawText(pixels, index) }
      case SceneDrawKind.AnalyticPathBand { return DrawPath(pixels, index) }
      default { return false }
    }
    return true
  }

  private func Border(pixels Span[uint32], value PerEdgeBorderRecord) bool {
    let transform = ResolveTransform(value.TransformIndex, out var scroll)
    if !AxisAligned(transform) { return DrawTransformedBorder(pixels, value, transform) }
    let radii = Vector4(value.RadiusTopLeft, value.RadiusTopRight, value.RadiusBottomRight, value.RadiusBottomLeft)
    let bounds = value.Bounds
    let box = Shape(bounds, transform, SoftwareBox.Normalize(bounds.Width, bounds.Height, radii))
    if box.Empty { return true }
    let top = MathF.Min(SnapWidth(value.TopWidth), bounds.Height)
    let right = MathF.Min(SnapWidth(value.RightWidth), bounds.Width)
    let bottom = MathF.Min(SnapWidth(value.BottomWidth), bounds.Height - top)
    let left = MathF.Min(SnapWidth(value.LeftWidth), bounds.Width - right)
    let edges = Vector4(top, right, bottom, left)
    let topColor = ColorComponents(value.TopColor, 1.0F)
    let rightColor = ColorComponents(value.RightColor, 1.0F)
    let bottomColor = ColorComponents(value.BottomColor, 1.0F)
    let leftColor = ColorComponents(value.LeftColor, 1.0F)
    let patterned = value.Style != uint32(BorderStyle.Solid)
    if !patterned && radii == Vector4.Zero {
      Paint(pixels, box.Inset(0.0F, 0.0F, 0.0F, bounds.Height - top, Vector4.Zero), SoftwarePaint{ Color: topColor })
      Paint(pixels, box.Inset(bounds.Width - right, top, 0.0F, bottom, Vector4.Zero), SoftwarePaint{ Color: rightColor })
      Paint(pixels, box.Inset(0.0F, bounds.Height - bottom, 0.0F, 0.0F, Vector4.Zero), SoftwarePaint{ Color: bottomColor })
      Paint(pixels, box.Inset(0.0F, top, bounds.Width - left, bottom, Vector4.Zero), SoftwarePaint{ Color: leftColor })
      return true
    }
    let inner = box.Inset(left, top, right, bottom, box.Radii - Vector4(MathF.Max(top, left), MathF.Max(top, right),
      MathF.Max(bottom, right), MathF.Max(bottom, left)))
    Paint(pixels, box, SoftwarePaint{ Expand: radii != Vector4.Zero, Border: true, Inner: inner,
      OuterClip: value.ClipOwnsOuterCoverage, Edges: edges, Color: topColor, Right: rightColor, Bottom: bottomColor,
      Left: leftColor, Pattern: patterned ? SoftwareBorderPattern(value.Style, box, edges) : SoftwareBorderPattern{} })
    return true
  }

  private func Paint(pixels Span[uint32], box SoftwareBox, paint SoftwarePaint) {
    if pathClipCount == 0 { PaintBox[SoftwareWithoutPathClip](pixels, box, in paint) }
    else { PaintBox[SoftwareWithPathClip](pixels, box, in paint) }
  }

  private func PaintBox[TClip](pixels Span[uint32], box SoftwareBox, in paint SoftwarePaint) {
    if box.Empty { return }
    let expansion = paint.OuterClip ? 1.0F : 0.5F
    let padx = paint.Expand ? (paint.Pattern.Style != 0u ? MathF.Abs(box.ScaleX) : MathF.Min(MathF.Abs(box.ScaleX), expansion)) : 0.0F
    let pady = paint.Expand ? (paint.Pattern.Style != 0u ? MathF.Abs(box.ScaleY) : MathF.Min(MathF.Abs(box.ScaleY), expansion)) : 0.0F
    var left = MathF.Max(box.Left - padx, 0.0F)
    var top = MathF.Max(box.Top - pady, 0.0F)
    var right = MathF.Min(box.Right + padx, float32(width))
    var bottom = MathF.Min(box.Bottom + pady, float32(height))
    for index in 0 ... clipCount { clipBoxes[index].ClampBounds(ref left, ref top, ref right, ref bottom) }
    let x0 = Math.Max(CeilPixel(left), damage.X)
    let x1 = Math.Min(CeilPixel(right), damage.Right)
    let y0 = Math.Max(CeilPixel(top), damage.Y)
    let y1 = Math.Min(CeilPixel(bottom), damage.Bottom)
    if x1 <= x0 || y1 <= y0 { return }
    let solid = !paint.Border && paint.GradientCount == 0
    let inner = !paint.Inner.Empty
    let packed = if solid { Encode(paint.Color) } else { 0u }
    var y = y0
    while y < y1 {
      let sy = float32(y) + 0.5F
      let row = pixels.Slice(RowOffset(y, targetLeft), targetWidth)
      y++
      box.Interior(sy, out var fullStart, out var fullEnd)
      for index in 0 ... clipCount {
        clipBoxes[index].Interior(sy, out var clipStart, out var clipEnd)
        clipRowStarts[index] = clipStart
        clipRowEnds[index] = clipEnd
        fullStart = Math.Max(fullStart, clipStart)
        fullEnd = Math.Min(fullEnd, clipEnd)
      }
      var innerStart = 0
      var innerEnd = 0
      if inner { paint.Inner.Interior(sy, out innerStart, out innerEnd) }
      if paint.OpaqueBorder {
        fullStart = Math.Max(fullStart, innerStart)
        fullEnd = Math.Min(fullEnd, innerEnd)
      }
      let start = Math.Clamp(fullStart, x0, x1)
      let end = Math.Clamp(fullEnd, start, x1)
      if paint.Border && innerEnd > innerStart {
        let gapStart = Math.Clamp(innerStart, x0, x1)
        let gapEnd = Math.Clamp(innerEnd, gapStart, x1)
        if gapStart > x0 { ShadeSpan[TClip](row, x0, gapStart, sy, box, in paint, false, inner) }
        if x1 > gapEnd { ShadeSpan[TClip](row, gapEnd, x1, sy, box, in paint, false, inner) }
        continue
      }
      if start > x0 { ShadeSpan[TClip](row, x0, start, sy, box, in paint, false, inner) }
      if end > start {
        if typeof(TClip) == typeof(SoftwareWithPathClip) {
          ShadeSpan[TClip](row, start, end, sy, box, in paint, true, inner)
        } else if solid {
          let interior = row.Slice(start - targetLeft, end - start)
          if paint.Color.W >= 1.0F { interior.Fill(packed) }
          else { BlendSolid(interior, packed) }
        } else if paint.GradientCount > 0 { GradientSpan(row, start, end, sy, box, in paint) }
        else { ShadeSpan[TClip](row, start, end, sy, box, in paint, true, inner) }
      }
      if x1 > end { ShadeSpan[TClip](row, end, x1, sy, box, in paint, false, inner) }
    }
  }

  private func ShadeSpan[TClip](row Span[uint32], start int32, end int32, y float32, box SoftwareBox,
    in paint SoftwarePaint, full bool, inner bool) {
    let localY = (y - box.Y) / box.ScaleY
    var stop = paint.GradientStart
    let ditherY = if paint.GradientCount > 0 { MathF.Floor(y + paint.Dither.Y) * 0.00583715F } else { 0.0F }
    var column = start
    while column < end {
      let x = column
      column++
      let sx = float32(x) + 0.5F
      var clip = 1.0F
      if typeof(TClip) == typeof(SoftwareWithPathClip) {
        clip = PathClipCoverage(x, int32(y))
        if clip <= 0.0F { continue }
      }
      if !full {
        for index in 0 ... clipCount {
          if x < clipRowStarts[index] || x >= clipRowEnds[index] { clip *= clipBoxes[index].Coverage(sx, y) }
        }
        if clip <= 0.0F { continue }
      }
      if paint.Pattern.Style != 0u && !paint.Expand {
        let point = Vector2((sx - box.X) / box.ScaleX, localY)
        Blend(ref row[x - targetLeft], RectangularBorderColor(point, Vector2(box.Width, box.Height), in paint) * clip)
        continue
      }
      let outer = full ? 1.0F : box.Coverage(sx, y)
      var coverage = outer
      var color = paint.Color
      if paint.Border {
        let innerFill = if inner { paint.Inner.Coverage(sx, y) } else { 0.0F }
        coverage = MathF.Max(outer - innerFill, 0.0F)
        if paint.OuterClip {
          coverage = if outer > 0.0F { coverage / outer }
            else if !inner || paint.Inner.Distance(sx, y) > box.Distance(sx, y) { 1.0F - innerFill } else { 0.0F }
        }
        if coverage <= 0.0F { continue }
        let localX = (sx - box.X) / box.ScaleX
        var distance = 1000000.0F
        color = Vector4.Zero
        var edge = -1
        if paint.Edges.X > 0.0F && localY < distance {
          distance = localY
          color = paint.Color
          edge = 0
        }
        if paint.Edges.Y > 0.0F && box.Width - localX < distance {
          distance = box.Width - localX
          color = paint.Right
          edge = 1
        }
        if paint.Edges.Z > 0.0F && box.Height - localY < distance {
          distance = box.Height - localY
          color = paint.Bottom
          edge = 2
        }
        if paint.Edges.W > 0.0F && localX < distance {
          color = paint.Left
          edge = 3
        }
        if paint.Pattern.Style != 0u && edge >= 0 {
          coverage *= paint.Pattern.Coverage(Vector2(localX, localY), paint.Edges[edge])
        }
      } else if paint.OpaqueBorder && !full {
        let innerFill = if inner { MathF.Min(paint.Inner.Coverage(sx, y), outer) } else { 0.0F }
        let remaining = 1.0F - MathF.Max(outer - innerFill, 0.0F)
        coverage = remaining > 0.00001F ? innerFill / remaining : 1.0F
      } else if paint.GradientCount > 0 && coverage > 0.0F {
        let uv = Vector2((sx - box.X) / (box.ScaleX * box.Width), localY / box.Height)
        color = GradientColor(in paint, uv, sx, ditherY, ref stop)
      }
      if coverage > 0.0F { Blend(ref row[x - targetLeft], color * (coverage * clip)) }
    }
  }
}

internal struct SoftwarePaint {
  internal var Color Vector4
  internal var Right Vector4
  internal var Bottom Vector4
  internal var Left Vector4
  internal var Edges Vector4
  internal var Inner SoftwareBox
  internal var Pattern SoftwareBorderPattern
  internal var Expand bool
  internal var Border bool
  internal var OpaqueBorder bool
  internal var OuterClip bool
  internal var GradientStart int32
  internal var GradientCount int32
  internal var GradientOpaque bool
  internal var Radial bool
  internal var Origin Vector2
  internal var Direction Vector2
  internal var Dither Vector2
}
