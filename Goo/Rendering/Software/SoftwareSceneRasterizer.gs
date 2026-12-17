package Goo

import System
import System.Collections.Generic
import System.Numerics
import System.Runtime.CompilerServices

internal struct SoftwarePixelBuffer {
  internal var Words ([]uint32)?
  internal var Bytes ([]uint8)?
  internal var Length int32

  shared {
    internal func FromWords(words []uint32, length int32) SoftwarePixelBuffer ->
      SoftwarePixelBuffer{Words: words, Length: length}

    internal func FromBytes(bytes []uint8, pixelLength int32) SoftwarePixelBuffer ->
      SoftwarePixelBuffer{Bytes: bytes, Length: pixelLength}
  }
}

private data struct SwClip(Quad SwQuad, Radii Vector4, LinearMask bool,
  MinP Vector2, MaxP Vector2, ClampMask int32) { }

private struct SwLayer {
  internal var Capacity int32
  internal var Offset int32
  internal var Record LayerRecord
  internal var Region VulkanDamageRegion
  internal var Drawing VulkanDamageRegion
  internal var Dither Vector2
  internal var ClipDepth int32
}

private struct SwPaint {
  internal var Color Vector4
  internal var Right Vector4
  internal var Bottom Vector4
  internal var Left Vector4
  internal var Edges Vector4
  internal var Inner SwBox
  internal var Pattern SwPattern
  internal var Border bool
  internal var OpaqueBorder bool
  internal var OuterClip bool
  internal var GradStart int32
  internal var GradCount int32
  internal var Radial bool
  internal var Origin Vector2
  internal var Dir Vector2
  internal var Dither Vector2
}

internal sealed class SoftwareSceneRasterizer : IDisposable {
  private const ParallelMin int32 = 307200
  private const MaxWorkers int32 = 8
  private let primary SwBand = SwBand()
  private let pool List[SwBand] = List[SwBand]()
  private let text SwText = SwText()
  private let paths SwPaths = SwPaths()
  private let layerBufs SwLayerPool = SwLayerPool()
  private var backdropBlur SwBlur?
  private var workerCount int32 = Math.Clamp(Environment.ProcessorCount - 1, 1, MaxWorkers)
  private var disposed bool

  internal init() { pool.Add(primary) }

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
  internal func Rasterize(frame SceneFrame, textScene VulkanTextScene, atlases VulkanTextAtlasSet,
    textScale Vector2, pixels SoftwarePixelBuffer, width int32, height int32, region VulkanDamageRegion,
    images SoftwareImageScene? = nil) {
    ObjectDisposedException.ThrowIf(disposed, this)
    let dmg = IntersectPx(region, Dmg(0, 0, width, height))
    if dmg.IsEmpty {
      RasterRegion = VulkanDamageRegion{}
      primary.ClearSkipped()
      return
    }
    let work = ReplayRegion(frame, width, height, dmg)
    RasterRegion = work
    text.Prepare(frame, textScene, atlases, textScale, work)
    paths.Prepare(frame, textScale, width, height, work, workerCount)
    if frame.LayerCount != 0 || frame.BackdropBlurCount != 0 {
      RasterizeLayers(frame, textScale, pixels, width, height, dmg, work, images)
      return
    }
    RunBands(pixels, PrepareBands(frame, width, height, dmg, images, false))
  }

  private func ReplayRegion(frame SceneFrame, w int32, h int32, dmg VulkanDamageRegion) VulkanDamageRegion {
    if frame.BackdropBlurCount == 0 || (dmg.Width == w && dmg.Height == h) { return dmg }
    let vp = Dmg(0, 0, w, h)
    var work = dmg
    var changed = true
    while changed {
      changed = false
      for i in 0 ... frame.BackdropBlurCount {
        let b = frame.BackdropBlur(i)
        let outR = IntersectPx(vp, SwBoundsPx(b.Bounds, true))
        let cap = IntersectPx(vp, Dmg(int32(b.OriginX), int32(b.OriginY),
          int32(b.ExtentWidth), int32(b.ExtentHeight)))
        if IntersectPx(work, outR).IsEmpty && IntersectPx(work, cap).IsEmpty { continue }
        let exp = unionSoftwareDamage(work, unionSoftwareDamage(cap, outR))
        if !SameReg(exp, work) {
          work = exp
          changed = true
        }
      }
    }
    return work
  }

  private func RasterizeLayers(frame SceneFrame, scale Vector2, pixels SoftwarePixelBuffer, w int32,
    h int32, dmg VulkanDamageRegion, work VulkanDamageRegion, images SoftwareImageScene?) {
    let useScratch = !SameReg(work, dmg)
    let blur = backdropBlur ??= SwBlur()
    let pxCount = checked(w * h)
    let scratch = useScratch ? layerBufs.Acquire(SwLayerPool.RootScratch, pxCount) : nil
    let root = useScratch ? SoftwarePixelBuffer.FromWords(scratch!!, pxCount) : pixels
    let bands = PrepareBands(frame, w, h, work, images, true)
    try {
      var start = 0
      if frame.BackdropBlurCount != 0 {
        for i in 0 ... frame.DrawRefCount {
          let d = frame.DrawRefs[i]
          if d.Kind != SceneDrawKind.BackdropBlur { continue }
          for b in 0 ... bands { BandAt(b).SetLayerPass(start, i, blur) }
          RunBands(root, bands)
          let cap = blur.Prepare(frame.BackdropBlur(d.Index), primary.LayerExtent(), scale, layerBufs)
          if cap.Width > 0 {
            let src = blur.CaptureSpan()
            if cap.X < 0 || cap.Y < 0 || cap.Right > w || cap.Bottom > h { src.Clear() }
            let rootSpan = SwPixelSpan(root)
            for b in 0 ... bands { BandAt(b).CopyBlurCapture(rootSpan, cap, src) }
            blur.Build(layerBufs)
          }
          start = i
        }
      }
      for b in 0 ... bands { BandAt(b).SetLayerPass(start, frame.DrawRefCount, blur) }
      RunBands(root, bands)
      if useScratch {
        let off = dmg.Y * w + dmg.X
        CopyRows(scratch!!.AsSpan(0, pxCount), w, off, SwPixelSpan(pixels), w, off, dmg.Width, dmg.Height)
      }
    } finally {
      for i in 0 ... bands { BandAt(i).LayerPixels = Array.Empty[uint32]() }
      blur.Release()
      layerBufs.EndFrame()
    }
  }

  private func PrepareBands(frame SceneFrame, w int32, h int32, work VulkanDamageRegion,
    images SoftwareImageScene?, withLayers bool) int32 {
    let bands = int64(work.Width) * work.Height >= ParallelMin ? Math.Min(workerCount, work.Height) : 1
    var y = work.Y
    for i in 0 ... bands {
      let next = work.Y + int32(int64(work.Height) * (i + 1) / bands)
      let band = BandAt(i)
      band.Prepare(frame, text, paths, w, h, Dmg(work.X, y, work.Width, next - y), images)
      if withLayers { band.LayerPixels = layerBufs.Acquire(i, band.PrepareLayers()) }
      y = next
    }
    return bands
  }

  private func BandAt(i int32) SwBand {
    while pool.Count <= i { pool.Add(SwBand()) }
    return pool[i]
  }

  private func RunBands(pixels SoftwarePixelBuffer, bands int32) ->
    SwParallel(bands, workerCount, (i int32) -> { BandAt(i).Rasterize(SwPixelSpan(pixels)) })

  internal func TrimCaches() {
    layerBufs.EndFrame()
    text.ClearCache()
    paths.ClearCache()
  }

  public func Dispose() {
    if disposed { return }
    disposed = true
    TrimCaches()
  }
}

private sealed partial class SwBand {
  private var frame SceneFrame
  private var text SwText
  private var paths SwPaths
  private var images SoftwareImageScene?
  private var width int32
  private var height int32
  private var damage VulkanDamageRegion
  private var rootDamage VulkanDamageRegion
  private var stopColors []Vector4 = Array.Empty[Vector4]()
  private var clips []SwClip = [24]SwClip
  private var pathClips []SwPlacement = [24]SwPlacement
  private var clipStack []int32 = Array.Empty[int32]()
  private let skipped []int32 = [int32(SceneDrawKind.BackdropBlur) + 1]int32
  private let shadowSamples []Vector3 = [16]Vector3
  private var layers []SwLayer = Array.Empty[SwLayer]()
  private var blur SwBlur
  private var clearRoot bool
  private var clipDepth int32
  private var clipCount int32
  private var pathClipCount int32
  private var layerDepth int32
  private var passStart int32
  private var passEnd int32
  private var targetLeft int32
  private var targetTop int32
  private var targetWidth int32
  private var layerDither Vector2
  internal var LayerPixels []uint32 = Array.Empty[uint32]()

  internal func ClearSkipped() { Array.Clear(skipped) }
  internal func SkippedCount(kind SceneDrawKind) int32 -> skipped[int32(kind)]
  private func RowOff(y int32, x int32) int32 -> (y - targetTop) * targetWidth + x - targetLeft

  internal prop SkippedDraws int32 {
    get {
      var n = 0
      for v in skipped { n += v }
      return n
    }
  }

  internal func Prepare(frame SceneFrame, text SwText, paths SwPaths, w int32, h int32,
    dmg VulkanDamageRegion, images SoftwareImageScene?) {
    this.frame = frame
    this.text = text
    this.images = images
    this.paths = paths
    width = w
    height = h
    rootDamage = dmg
    clearRoot = true
    layerDepth = 0
    clipDepth = 0
    passStart = 0
    passEnd = frame.DrawRefCount
    SetLayerTarget()
    ClearSkipped()
    if stopColors.Length < frame.GradientStopCount { stopColors = [frame.GradientStopCount]Vector4 }
    if clipStack.Length < frame.RectClipCount { clipStack = [frame.RectClipCount]int32 }
  }

  internal func PrepareLayers() int32 {
    var depth = 0
    var maxDepth = 0
    for i in 0 ... frame.DrawRefCount {
      let d = frame.DrawRefs[i]
      if d.Kind == SceneDrawKind.LayerBegin {
        if depth == layers.Length { Array.Resize(ref layers, Math.Max(4, depth * 2)) }
        if depth == maxDepth {
          layers[depth].Capacity = 0
          maxDepth++
        }
        let r = IntersectPx(rootDamage, ExtentPx(frame.Layer(d.Index)))
        layers[depth].Capacity = Math.Max(layers[depth].Capacity, checked(r.Width * r.Height))
        depth++
      } else if d.Kind == SceneDrawKind.LayerEnd { depth-- }
    }
    var count = 0
    for i in 0 ... maxDepth {
      layers[i].Offset = count
      count = checked(count + layers[i].Capacity)
    }
    return count
  }

  internal func SetLayerPass(start int32, end int32, blur SwBlur) {
    passStart = start
    passEnd = end
    this.blur = blur
  }

  internal func LayerExtent() VulkanDamageRegion ->
    layerDepth == 0 ? Dmg(0, 0, width, height) : ExtentPx(layers[layerDepth - 1].Record)

  private func LayerSpan(root Span[uint32]) Span[uint32] ->
    layerDepth == 0 ? root : Span[uint32](LayerPixels, layers[layerDepth - 1].Offset,
      layers[layerDepth - 1].Region.Width * layers[layerDepth - 1].Region.Height)

  internal func CopyBlurCapture(root Span[uint32], cap VulkanDamageRegion, dst Span[uint32]) {
    let r = IntersectPx(cap, layerDepth == 0 ? rootDamage : layers[layerDepth - 1].Region)
    if !r.IsEmpty {
      CopyRows(LayerSpan(root), targetWidth, RowOff(r.Y, r.X), dst, cap.Width,
        (r.Y - cap.Y) * cap.Width + r.X - cap.X, r.Width, r.Height)
    }
  }

  internal func Rasterize(root Span[uint32]) {
    if clearRoot {
      for y in damage.Y ... damage.Bottom { root.Slice(RowOff(y, damage.X), damage.Width).Clear() }
      clearRoot = false
    }
    var px = LayerSpan(root)
    for i in passStart ... passEnd {
      let d = frame.DrawRefs[i]
      switch d.Kind {
        case SceneDrawKind.Transform { }
        case SceneDrawKind.RectClipBegin {
          clipStack[clipDepth] = d.Index
          clipDepth++
        }
        case SceneDrawKind.RectClipEnd { clipDepth-- }
        case SceneDrawKind.LayerBegin {
          BeginLayer(px, d.Index)
          px = LayerSpan(root)
        }
        case SceneDrawKind.LayerEnd {
          layerDepth--
          clipDepth = layers[layerDepth].ClipDepth
          SetLayerTarget()
          px = LayerSpan(root)
          CompositeLayer(px, layers[layerDepth], d.ClipChainId)
        }
        case SceneDrawKind.BackdropBlur {
          if !SetupClips(d.ClipChainId, out var vis) { skipped[int32(d.Kind)]++ }
          else if vis { DrawBlur(px) }
        }
        default {
          let cid = d.Kind == SceneDrawKind.CachedTextSegment
            ? (frame.CachedTextSegments[d.Index].Segment?.ClipChainId ?? 0) : d.ClipChainId
          if !SetupClips(cid, out var vis) || (vis && !Draw(px, d)) { skipped[int32(d.Kind)]++ }
        }
      }
    }
  }

  private func BeginLayer(parent Span[uint32], idx int32) {
    let rec = frame.Layer(idx)
    let reg = IntersectPx(rootDamage, ExtentPx(rec))
    let dst = Span[uint32](LayerPixels, layers[layerDepth].Offset, reg.Width * reg.Height)
    if (rec.Flags & uint32(LayerRecordFlags.PreservesBackdrop)) != 0u {
      let cp = IntersectPx(reg, layerDepth == 0 ? rootDamage : layers[layerDepth - 1].Region)
      if cp.Width != reg.Width || cp.Height != reg.Height { dst.Clear() }
      if !cp.IsEmpty {
        CopyRows(parent, targetWidth, RowOff(cp.Y, cp.X), dst, reg.Width,
          (cp.Y - reg.Y) * reg.Width + cp.X - reg.X, cp.Width, cp.Height)
      }
    } else { dst.Clear() }
    let c = frame.Layers[idx]
    let phase = c.ReferenceIndex < 0 ? Vector2(c.OriginX, c.OriginY)
      : Vector2(frame.LayerCoverage[c.ReferenceIndex].CaptureOriginX,
          frame.LayerCoverage[c.ReferenceIndex].CaptureOriginY)
    layers[layerDepth] = SwLayer{
      Capacity: layers[layerDepth].Capacity, Offset: layers[layerDepth].Offset,
      Record: rec, Region: reg, Dither: -phase, ClipDepth: clipDepth,
      Drawing: (rec.Flags & uint32(LayerRecordFlags.ExpandedBackdropCapture)) != 0u
        ? IntersectPx(reg, SwBoundsPx(rec.Bounds, false)) : reg,
    }
    layerDepth++
    SetLayerTarget()
  }

  private func SetLayerTarget() {
    let on = layerDepth > 0
    let l = on ? layers[layerDepth - 1] : SwLayer{}
    targetLeft = on ? l.Region.X : 0
    targetTop = on ? l.Region.Y : 0
    targetWidth = on ? l.Region.Width : width
    damage = on ? l.Drawing : rootDamage
    layerDither = on ? l.Dither : Vector2.Zero
  }

  private func CompositeLayer(parent Span[uint32], l SwLayer, chain int32) {
    let rec = l.Record
    if rec.EffectIndex >= 0 { skipped[int32(SceneDrawKind.GeneratorEffect)]++ }
    if !SetupClips(chain, out var vis) {
      skipped[int32(SceneDrawKind.LayerEnd)]++
      return
    }
    if !vis || rec.Opacity == 0.0F { return }
    let reg = IntersectPx(damage, IntersectPx(l.Region, SwBoundsPx(rec.Bounds, true)))
    let pres = (rec.Flags & uint32(LayerRecordFlags.PreservesBackdrop)) != 0u
    let mode = BlendMode(int32(rec.BlendMode))
    for y in reg.Y ... reg.Bottom {
      let row = parent.Slice(RowOff(y, reg.X), reg.Width)
      let src = ReadOnlySpan[uint32](LayerPixels,
        l.Offset + (y - l.Region.Y) * l.Region.Width + reg.X - l.Region.X, reg.Width)
      ClipInterior(reg.X, reg.Right, y, out var f0, out var f1)
      for i in 0 ... reg.Width {
        let s = src[i]
        if s == 0u && !pres { continue }
        let x = reg.X + i
        let op = x >= f0 && x < f1 ? rec.Opacity : rec.Opacity * ClipCov(x, y)
        if op <= 0.0F { continue }
        row[i] = pres ? (op >= 1.0F ? s : SwEncode(Vector4.Lerp(SwDecode(row[i]), SwDecode(s), op)))
          : BlendLayerPx(row[i], s, op, mode)
      }
    }
  }

  private func DrawBlur(px Span[uint32]) {
    if blur.Capture.IsEmpty { return }
    let op = blur.Record.Opacity
    let opaque = op >= 0.9999F
    let reg = IntersectPx(damage, blur.Area)
    let vals = blur.HorizontalSpan()
    let first = reg.X - blur.Area.X
    for y in reg.Y ... reg.Bottom {
      blur.PrepareVerticalRow(y)
      ClipInterior(reg.X, reg.Right, y, out var f0, out var f1)
      let row = px.Slice(RowOff(y, reg.X), reg.Width)
      let inStart = Math.Clamp(f0 - reg.X, 0, reg.Width)
      let inEnd = Math.Clamp(f1 - reg.X, inStart, reg.Width)
      for i in 0 ... inStart {
        let m = op * ClipCov(reg.X + i, y)
        if m <= 0.0F { continue }
        let c = blur.SampleVerticalPrepared(vals, first + i)
        row[i] = SwEncode(m >= 0.9999F ? c : Vector4.Lerp(SwDecode(row[i]), c, m))
      }
      if opaque {
        for i in inStart ... inEnd { row[i] = SwEncode(blur.SampleVerticalPrepared(vals, first + i)) }
      } else {
        for i in inStart ... inEnd {
          let c = blur.SampleVerticalPrepared(vals, first + i)
          row[i] = SwEncode(Vector4.Lerp(SwDecode(row[i]), c, op))
        }
      }
      for i in inEnd ... reg.Width {
        let m = op * ClipCov(reg.X + i, y)
        if m <= 0.0F { continue }
        let c = blur.SampleVerticalPrepared(vals, first + i)
        row[i] = SwEncode(m >= 0.9999F ? c : Vector4.Lerp(SwDecode(row[i]), c, m))
      }
    }
  }

  private func ClampedRect(l float32, t float32, r float32, b float32) VulkanDamageRegion {
    var x0 = l
    var y0 = t
    var x1 = r
    var y1 = b
    for i in 0 ... clipCount {
      let c = clips[i]
      if (c.ClampMask & 1) != 0 { x0 = MathF.Max(x0, c.MinP.X) }
      if (c.ClampMask & 2) != 0 { y0 = MathF.Max(y0, c.MinP.Y) }
      if (c.ClampMask & 4) != 0 { x1 = MathF.Min(x1, c.MaxP.X) }
      if (c.ClampMask & 8) != 0 { y1 = MathF.Min(y1, c.MaxP.Y) }
    }
    let lx = ClampPx(x0, damage.X, damage.Right)
    let ly = ClampPx(y0, damage.Y, damage.Bottom)
    let w = ClampPx(x1, lx, damage.Right) - lx
    let h = ClampPx(y1, ly, damage.Bottom) - ly
    return w > 0 && h > 0 ? Dmg(lx, ly, w, h) : VulkanDamageRegion{}
  }

  private func SetupClips(chain int32, out vis bool) bool {
    clipCount = 0
    pathClipCount = 0
    vis = true
    var cur = chain
    while cur > 0 {
      let c = frame.ClipChains[cur]
      if (c.Flags & uint32(SceneClipChainFlags.Zero)) != 0u || c.MaskIndex < 0 {
        vis = false
        return true
      }
      let m = frame.ClipMasks[c.MaskIndex]
      let ok = !m.IsAnalytic ? AddPathClip(c.MaskIndex, out vis)
        : AddClip(m.Bounds, m.TransformIndex,
            Vector4(m.RadiusTopLeft, m.RadiusTopRight, m.RadiusBottomRight, m.RadiusBottomLeft),
            m.LinearMask, out vis)
      if !ok || !vis { return ok }
      cur = c.ParentIndex
    }
    var rect = clipDepth > 0 ? clipStack[clipDepth - 1] : -1
    while rect >= 0 {
      let r = frame.RectClips[rect]
      if r.Bounds.IsEmpty || !AddClip(r.Bounds, r.TransformIndex, Vector4.Zero, false, out vis) || !vis {
        vis = false
        return true
      }
      rect = r.ParentIndex
    }
    return true
  }

  private func AddClip(b ConservativeBounds, idx int32, radii Vector4, lin bool, out vis bool) bool {
    let tr = SwResolveTr(frame, idx, out _)
    let norm = lin ? Vector4.Max(radii, Vector4.Zero) : SwBox.Norm(b.Width, b.Height, radii)
    let q = SwQuad(b, tr)
    let axis = AxisAligned(tr)
    vis = q.Valid && (axis || MathF.Abs(tr.GetDeterminant()) > 1e-7F)
    if !vis { return true }
    q.Bounds(Vector2.Zero, q.Size, out var minP, out var maxP)
    let pad = Vector2(lin || !axis ? 2.0F : 0.5F)
    let mask = !lin ? 15 : (!axis ? 0
      : (((tr.M11 > 0.0F ? norm.W : norm.Y) > 0.0F ? 1 : 0)
        | ((tr.M22 > 0.0F ? norm.X : norm.Z) > 0.0F ? 2 : 0)
        | ((tr.M11 > 0.0F ? norm.Y : norm.W) > 0.0F ? 4 : 0)
        | ((tr.M22 > 0.0F ? norm.Z : norm.X) > 0.0F ? 8 : 0)))
    if clipCount == clips.Length { Array.Resize(ref clips, clips.Length * 2) }
    clips[clipCount] = SwClip(q, norm, lin, minP - pad, maxP + pad, mask)
    clipCount++
    return true
  }

  private func AddPathClip(idx int32, out vis bool) bool {
    let p = paths.Clips[idx]
    vis = p.Mask.Width > 0
    if !p.Supported || !vis { return p.Supported }
    let r = frame.ClipMasks[idx]
    if !AddClip(r.Bounds, r.TransformIndex, Vector4.Zero, false, out vis) { return false }
    if pathClipCount == pathClips.Length { Array.Resize(ref pathClips, pathClips.Length * 2) }
    pathClips[pathClipCount] = p
    pathClipCount++
    return true
  }

  private func ClipInterior(l int32, r int32, y int32, out start int32, out end int32) {
    start = l
    end = pathClipCount != 0 ? l : r
    let sy = float32(y) + 0.5F
    for i in 0 ... clipCount {
      if end <= start { return }
      let c = clips[i]
      if c.LinearMask {
        end = start
        return
      }
      let pad = Vector2(Max4(c.Radii)) + Vector2.Max(c.Quad.Footprint * 0.5F, Vector2(0.0001F))
      c.Quad.Span(sy, pad, c.Quad.Size - pad, ref start, ref end)
    }
  }

  private func ClipCov(x int32, y int32) float32 {
    var cov = 1.0F
    for i in 0 ... pathClipCount {
      let clip = pathClips[i]
      let m = clip.Mask
      let lx = x - clip.Left
      let ly = y - clip.Top
      if lx < 0 || lx >= m.Width || ly < 0 || ly >= m.Height { return 0.0F }
      cov *= float32(m.Pixels[ly * m.Width + lx]) / 255.0F
      if cov <= 0.0F { return 0.0F }
    }
    let sx = float32(x) + 0.5F
    let sy = float32(y) + 0.5F
    for i in 0 ... clipCount {
      let c = clips[i]
      let pt = c.Quad.Point(sx, sy)
      cov *= c.LinearMask ? SwBox.LinearFade(pt.X, pt.Y, c.Quad.Size.X, c.Quad.Size.Y, c.Radii)
        : c.Quad.Coverage(pt, c.Quad.Size, c.Radii)
      if cov <= 0.0F { return 0.0F }
    }
    return cov
  }

  private func PaintPathMask(px Span[uint32], p SwPlacement, color Vector4) bool {
    if !p.Supported { return false }
    let m = p.Mask
    if m.Width <= 0 { return true }
    let box = IntersectPx(damage, Dmg(p.Left, p.Top, m.Width, m.Height))
    for y in box.Y ... box.Bottom {
      let row = px.Slice(RowOff(y, box.X), box.Width)
      let off = (y - p.Top) * m.Width + box.X - p.Left
      ClipInterior(box.X, box.Right, y, out var f0, out var f1)
      for x in 0 ... row.Length {
        let v = m.Pixels[off + x]
        if v == 0 { continue }
        let clip = box.X + x >= f0 && box.X + x < f1 ? 1.0F : ClipCov(box.X + x, y)
        if clip > 0.0F { SwBlend(ref row[x], color * (float32(v) / 255.0F * clip)) }
      }
    }
    return true
  }

  private func PaintSolid(px Span[uint32], b ConservativeBounds, tr Matrix3x2, c Vector4) ->
    PaintShape(px, b, tr, Vector4.Zero, SwPaint{Color: c})

  private func Draw(px Span[uint32], d DrawRef) bool {
    let i = d.Index
    switch d.Kind {
      case SceneDrawKind.SolidBox {
        let s = frame.SolidBoxes[i]
        var tr = SwResolveTr(frame, s.TransformIndex, out _)
        var b = s.Bounds
        if AxisAligned(tr) && s.SnapToPixels {
          let p0 = Vector2(tr.M11 * b.X + tr.M31, tr.M22 * b.Y + tr.M32)
          let p1 = p0 + Vector2(b.Width * tr.M11, b.Height * tr.M22)
          let lo = Vector2(MathF.Round(MathF.Min(p0.X, p1.X)), MathF.Round(MathF.Min(p0.Y, p1.Y)))
          let hi = Vector2(MathF.Round(MathF.Max(p0.X, p1.X)), MathF.Round(MathF.Max(p0.Y, p1.Y)))
          b = ConservativeBounds{X: lo.X, Y: lo.Y, Width: hi.X - lo.X, Height: hi.Y - lo.Y}
          tr = Matrix3x2.Identity
        }
        PaintSolid(px, b, tr, SwColorComp(s.Color, s.Opacity))
      }
      case SceneDrawKind.RoundedBox {
        let s = frame.RoundedBoxes[i]
        let b = s.Bounds
        let r = SwBox.Norm(b.Width, b.Height,
          Vector4(s.RadiusTopLeft, s.RadiusTopRight, s.RadiusBottomRight, s.RadiusBottomLeft))
        let ix = SnapW(s.OpaqueBorderWidth)
        let iy = SnapW(s.OpaqueBorderHeight)
        let ob = ix > 0.0F && iy > 0.0F
        let paint = SwPaint{
          Color: SwColorComp(s.Color, s.Opacity), OpaqueBorder: ob,
          Inner: ob ? SwBox.Local(b.Width, b.Height, r).Inset(ix, iy, ix, iy,
            r - Vector4(MathF.Max(ix, iy))) : SwBox{},
        }
        PaintShape(px, b, SwResolveTr(frame, s.TransformIndex, out _), r, in paint)
      }
      case SceneDrawKind.PerEdgeBorder { return Border(px, frame.PerEdgeBorders[i]) }
      case SceneDrawKind.Shadow { return DrawShadow(px, i) }
      case SceneDrawKind.Underline {
        let u = frame.Underlines[i]
        PaintSolid(px, u.Bounds, SwResolveTr(frame, u.TransformIndex, out _), SwColorComp(u.Color, 1.0F))
      }
      case SceneDrawKind.LinearGradient {
        let g = frame.LinearGradients[i]
        return Gradient(px, g.Bounds, g.TransformIndex,
          Vector4(g.RadiusTopLeft, g.RadiusTopRight, g.RadiusBottomRight, g.RadiusBottomLeft),
          Vector2(g.StartX, g.StartY), Vector2(g.EndX - g.StartX, g.EndY - g.StartY),
          g.StopStart, g.StopCount, g.Opacity, false)
      }
      case SceneDrawKind.RadialGradient {
        let g = frame.RadialGradients[i]
        return Gradient(px, g.Bounds, g.TransformIndex,
          Vector4(g.RadiusTopLeft, g.RadiusTopRight, g.RadiusBottomRight, g.RadiusBottomLeft),
          Vector2(g.CenterX, g.CenterY), Vector2(g.RadiusX, g.RadiusY),
          g.StopStart, g.StopCount, g.Opacity, true)
      }
      case SceneDrawKind.CachedImage { return DrawImage(px, frame.CachedImages[i]) }
      case SceneDrawKind.CachedTextSegment { return DrawText(px, i) }
      case SceneDrawKind.AnalyticPathBand {
        let p = paths.Draws[i]
        let r = frame.AnalyticPathBands[i]
        let c = SwColorComp(r.FillColor, r.Opacity)
        return c.W <= 0.0F ? p.Supported : PaintPathMask(px, p, c)
      }
      default { return false }
    }
    return true
  }

  private func Border(px Span[uint32], v PerEdgeBorderRecord) bool {
    let b = v.Bounds
    if b.IsEmpty { return true }
    let tr = SwResolveTr(frame, v.TransformIndex, out _)
    let r = SwBox.Norm(b.Width, b.Height,
      Vector4(v.RadiusTopLeft, v.RadiusTopRight, v.RadiusBottomRight, v.RadiusBottomLeft))
    let top = MathF.Min(SnapW(v.TopWidth), b.Height)
    let right = MathF.Min(SnapW(v.RightWidth), b.Width)
    let bot = MathF.Min(SnapW(v.BottomWidth), b.Height - top)
    let left = MathF.Min(SnapW(v.LeftWidth), b.Width - right)
    let tc = SwColorComp(v.TopColor, 1.0F)
    let rc = SwColorComp(v.RightColor, 1.0F)
    let bc = SwColorComp(v.BottomColor, 1.0F)
    let lc = SwColorComp(v.LeftColor, 1.0F)
    if v.Style == uint32(BorderStyle.Solid) && r == Vector4.Zero {
      let ih = b.Height - top - bot
      PaintSolid(px, ConservativeBounds{X: b.X, Y: b.Y, Width: b.Width, Height: top}, tr, tc)
      PaintSolid(px, ConservativeBounds{X: b.Right - right, Y: b.Y + top, Width: right, Height: ih}, tr, rc)
      PaintSolid(px, ConservativeBounds{X: b.X, Y: b.Bottom - bot, Width: b.Width, Height: bot}, tr, bc)
      PaintSolid(px, ConservativeBounds{X: b.X, Y: b.Y + top, Width: left, Height: ih}, tr, lc)
      return true
    }
    let q = SwQuad(b, tr)
    if !q.Valid { return true }
    let box = SwBox.Local(b.Width, b.Height, r)
    let edges = Vector4(top, right, bot, left)
    let paint = SwPaint{
      Border: true, OuterClip: v.ClipOwnsOuterCoverage, Edges: edges,
      Inner: box.Inset(left, top, right, bot, r - Vector4(MathF.Max(top, left),
        MathF.Max(top, right), MathF.Max(bot, right), MathF.Max(bot, left))),
      Color: tc, Right: rc, Bottom: bc, Left: lc,
      Pattern: v.Style != 0u ? SwPattern(v.Style, box, edges, q.Footprint) : SwPattern{},
    }
    PaintShape(px, b, tr, r, in paint)
    return true
  }

  private func DrawImage(px Span[uint32], v CachedImageRefRecord) bool {
    guard let img = images?.Lookup(v.ImageId) ?? text.LookupBitmap(v.ImageId) else { return false }
    if v.Opacity <= 0.0F { return true }
    let q = SwQuad(v.Bounds, SwResolveTr(frame, v.TransformIndex, out _))
    if !q.Valid { return true }
    q.Bounds(Vector2.Zero, q.Size, out var minP, out var maxP)
    let box = ClampedRect(minP.X, minP.Y, maxP.X, maxP.Y)
    if box.IsEmpty { return true }
    let baseL = img.Levels[0]
    let uvScale = Vector2(v.SourceWidth, v.SourceHeight) / q.Size
    let uvOrig = Vector2(v.SourceX, v.SourceY)
    let texScale = uvScale * Vector2(float32(baseL.Width), float32(baseL.Height))
    let near = v.Sampling == 0u
    let rho = MathF.Max((q.Dx * texScale).Length(), (q.Dy * texScale).Length())
    let lod = near ? 0.0F : Math.Clamp(MathF.Log2(rho), 0.0F, float32(img.MipCount - 1))
    let first = int32(lod)
    let wt = lod - float32(first)
    let lvl = img.Levels[first]
    let next = img.Levels[Math.Min(first + 1, img.MipCount - 1)]
    let op = Sat(v.Opacity)
    let opaque = img.Opaque && op == 1.0F
    let axis = q.Dx.Y == 0.0F && q.Dy.X == 0.0F
    for y in box.Y ... box.Bottom {
      let sy = float32(y) + 0.5F
      var s = box.X
      var e = box.Right
      if !axis {
        q.Span(sy, Vector2.Zero, q.Size, ref s, ref e)
        if e <= s { continue }
      }
      let row = px.Slice(RowOff(y, s), e - s)
      ClipInterior(s, e, y, out var c0, out var c1)
      for x in s ... e {
        let full = x >= c0 && x < c1
        let cov = full ? 1.0F : ClipCov(x, y)
        if cov <= 0.0F { continue }
        let pt = uvOrig + q.Point(float32(x) + 0.5F, sy) * uvScale
        var c = lvl.Sample(pt.X, pt.Y, near)
        if wt > 0.0F { c = Vector4.Lerp(c, next.Sample(pt.X, pt.Y, false), wt) }
        if full && opaque { row[x - s] = SwEncode(c) } else { SwBlend(ref row[x - s], c * (cov * op)) }
      }
    }
    return true
  }

  private func Gradient(px Span[uint32], b ConservativeBounds, trIdx int32, radii Vector4,
    orig Vector2, span Vector2, first int32, count int32, op float32, radial bool) bool {
    let tr = SwResolveTr(frame, trIdx, out var scroll)
    for i in first ... (first + count) { stopColors[i] = SwColorComp(frame.GradientStops[i].Color, op) }
    let s = Vector2.Max(Vector2(b.Width, b.Height), Vector2(0.0001F))
    let dir = radial ? Vector2.Max(span / s, Vector2(0.0001F))
      : (span / s) / MathF.Max((span / s).LengthSquared(), 0.0001F)
    let ph = (scroll + layerDither) * 16.0F
    let paint = SwPaint{
      GradStart: first, GradCount: count, Radial: radial,
      Origin: (orig - Vector2(b.X, b.Y)) / s, Dir: dir,
      Dither: Vector2(float32(Math.Clamp(int32(MathF.Round(ph.X)), -134217728, 134217727)),
        float32(Math.Clamp(int32(MathF.Round(ph.Y)), -2097152, 2097151))) / 16.0F,
    }
    PaintShape(px, b, tr, radii, in paint)
    return true
  }

  private func GradColor(in p SwPaint, uv Vector2, sx float32, dy float32, ref next int32) Vector4 {
    let vec = uv - p.Origin
    let t = Sat(p.Radial ? (vec / p.Dir).Length() : Vector2.Dot(vec, p.Dir))
    let first = p.GradStart
    let last = first + p.GradCount
    let stops = frame.GradientStops
    while next < last && stops[next].Offset <= t { next++ }
    while next > first && stops[next - 1].Offset > t { next-- }
    var c = stopColors[Math.Max(next - 1, first)]
    if next > first && next < last {
      let a = stops[next - 1].Offset
      c = Vector4.Lerp(c, stopColors[next], (t - a) / (stops[next].Offset - a))
    }
    if c.W <= 0.0F { return c }
    let n = Ign(MathF.Floor(sx + p.Dither.X), dy)
    let mv = Vector4(c.W)
    let d = Vector4.Clamp(Vector4.Clamp(c, Vector4.Zero, mv) + Vector4((n - 0.5F) * (c.W / 255.0F)),
      Vector4.Zero, mv)
    return Vector4(d.X, d.Y, d.Z, c.W)
  }

  private func PaintShape(px Span[uint32], b ConservativeBounds, tr Matrix3x2,
    radii Vector4, in p SwPaint) {
    let q = SwQuad(b, tr)
    if !q.Valid { return }
    let axis = AxisAligned(tr)
    let pad = if axis && radii != Vector4.Zero {
      let sc = Vector2(MathF.Abs(tr.M11), MathF.Abs(tr.M22))
      p.Pattern.Style != 0u ? sc : Vector2.Min(sc, Vector2(p.OuterClip ? 1.0F : 0.5F))
    } else { Vector2.Zero }
    q.Bounds(axis ? Vector2.Zero : -Vector2.One, axis ? q.Size : q.Size + Vector2.One,
      out var minP, out var maxP)
    let box = ClampedRect(axis ? MathF.Max(minP.X - pad.X, 0.0F) : minP.X,
      axis ? MathF.Max(minP.Y - pad.Y, 0.0F) : minP.Y,
      axis ? MathF.Min(maxP.X + pad.X, float32(width)) : maxP.X,
      axis ? MathF.Min(maxP.Y + pad.Y, float32(height)) : maxP.Y)
    if box.IsEmpty { return }
    let solid = !p.Border && p.GradCount == 0
    let fast = pathClipCount == 0 && solid
    let packed = solid && p.Color.W >= 1.0F ? SwEncode(p.Color) : 0u
    let useIn = p.OpaqueBorder || p.Border
    let shape = useIn ? Vector2(p.Inner.Width, p.Inner.Height) : q.Size
    let orig = useIn ? Vector2(p.Inner.X, p.Inner.Y) : Vector2.Zero
    let margin = Vector2(Max4(useIn ? p.Inner.Radii : radii)) + q.Footprint * 0.5F
    for y in box.Y ... box.Bottom {
      let sy = float32(y) + 0.5F
      var x0 = box.X
      var x1 = box.Right
      if !axis {
        q.Span(sy, -Vector2.One, q.Size + Vector2.One, ref x0, ref x1)
        if x1 <= x0 { continue }
      }
      let row = px.Slice(RowOff(y, x0), x1 - x0)
      var s = x0
      var e = x0
      if fast || p.Border {
        e = x1
        q.Span(sy, orig + margin, orig + shape - margin, ref s, ref e)
        if fast && e > s {
          ClipInterior(s, e, y, out s, out e)
          if e > s {
            let span = row.Slice(s - x0, e - s)
            if p.Color.W >= 1.0F { span.Fill(packed) }
            else { for x in 0 ... span.Length { SwBlend(ref span[x], p.Color) } }
          }
        }
      }
      ShadeSpan(row, x0, x0, s, y, in q, radii, in p)
      ShadeSpan(row, x0, e, x1, y, in q, radii, in p)
    }
  }

  private func ShadeSpan(row Span[uint32], left int32, start int32, end int32, y int32,
    in q SwQuad, radii Vector4, in p SwPaint) {
    if end <= start { return }
    let sy = float32(y) + 0.5F
    let dy = p.GradCount > 0 ? MathF.Floor(sy + p.Dither.Y) * 0.00583715F : 0.0F
    let inn = p.Inner
    let inOrig = Vector2(inn.X, inn.Y)
    let inSize = Vector2(inn.Width, inn.Height)
    let outBox = SwBox.Local(q.Size.X, q.Size.Y, radii)
    ClipInterior(start, end, y, out var c0, out var c1)
    var stop = p.GradStart
    for x in start ... end {
      let clip = x >= c0 && x < c1 ? 1.0F : ClipCov(x, y)
      if clip <= 0.0F { continue }
      let loc = q.Point(float32(x) + 0.5F, sy)
      if p.Pattern.Style != 0u && radii == Vector4.Zero {
        SwBlend(ref row[x - left], RectBorderColor(loc, q.Size, in p) * clip)
        continue
      }
      let outer = q.Coverage(loc, q.Size, radii)
      var cov = outer
      var color = p.Color
      if p.Border || p.OpaqueBorder {
        let mask = q.Coverage(loc - inOrig, inSize, inn.Radii)
        if p.Border {
          cov = MathF.Max(outer - mask, 0.0F)
          if p.OuterClip {
            cov = outer > 0.0F ? cov / outer
              : (inn.Empty || inn.Distance(loc.X, loc.Y) > outBox.Distance(loc.X, loc.Y) ? 1.0F - mask : 0.0F)
          }
          if cov <= 0.0F { continue }
          let d = Vector4(loc.Y, q.Size.X - loc.X, q.Size.Y - loc.Y, loc.X)
          var best = 1e6F
          var edge = -1
          for e in 0 ... 4 {
            if p.Edges[e] > 0.0F && d[e] < best {
              best = d[e]
              edge = e
            }
          }
          if edge < 0 { continue }
          color = EdgeColor(in p, edge)
          if p.Pattern.Style != 0u { cov *= p.Pattern.Coverage(loc, p.Edges[edge]) }
        } else {
          let fill = MathF.Min(mask, outer)
          let rem = 1.0F - MathF.Max(outer - fill, 0.0F)
          cov = rem > 1e-5F ? fill / rem : 1.0F
        }
      } else if p.GradCount > 0 && cov > 0.0F {
        color = GradColor(in p, loc / q.Size, float32(x) + 0.5F, dy, ref stop)
      }
      if cov > 0.0F { SwBlend(ref row[x - left], color * (cov * clip)) }
    }
  }

  private func DrawShadow(px Span[uint32], idx int32) bool {
    let v = frame.Shadows[idx]
    let color = SwColorComp(v.Color, 1.0F)
    if v.MaskIndex >= 0 { return PaintPathMask(px, paths.Shadows[idx], color) }
    let b = v.Bounds
    if b.IsEmpty || color == Vector4.Zero { return true }
    let tr = SwResolveTr(frame, v.TransformIndex, out var scroll)
    let q = SwQuad(SwShadowQuad(v, out var exp), tr)
    if !q.Valid { return true }
    let r = Vector4(v.RadiusTopLeft, v.RadiusTopRight, v.RadiusBottomRight, v.RadiusBottomLeft)
    let ins = v.Inset ? exp + v.Spread : exp - v.Spread
    var src = SwBox{X: ins, Y: ins, Width: q.Size.X - ins * 2.0F, Height: q.Size.Y - ins * 2.0F,
      Radii: v.Inset ? Vector4.Max(r - Vector4(v.Spread), Vector4.Zero) : r}
    if !v.Inset && src.Empty { return true }
    if !src.Empty { src = NormShadow(src) }
    let baseBox = NormShadow(SwBox{X: exp - v.OffsetX, Y: exp - v.OffsetY,
      Width: b.Width, Height: b.Height, Radii: r})
    PaintShadow(px, in q, src, baseBox, color, scroll, v.Blur, v.Inset)
    return true
  }

  private func PaintShadow(px Span[uint32], in q SwQuad, src SwBox, baseBox SwBox,
    color Vector4, dither Vector2, blurR float32, inset bool) {
    q.Bounds(Vector2.Zero, q.Size, out var minP, out var maxP)
    let box = ClampedRect(minP.X, minP.Y, maxP.X, maxP.Y)
    if box.IsEmpty { return }
    let dx = q.Dx
    let dy = q.Dy
    let edgeMin = MathF.Min(dx.Length(), dy.Length())
    let edgeMax = dx.Length() + dy.Length()
    let sigma = blurR * 0.5F
    let blur = sigma > 0.0F
    let gScale = blur ? MathF.Min(256.0F / (blurR * 0.707106781185F), Single.MaxValue) : 0.0F
    let halfW = src.Width * 0.5F
    let srcR = Max4(src.Radii)
    let srcO = Vector2(src.X, src.Y)
    let srcE = srcO + Vector2(src.Width, src.Height)
    let baseO = Vector2(baseBox.X, baseBox.Y)
    let baseE = baseO + Vector2(baseBox.Width, baseBox.Height)
    let outset = Vector2(inset || !blur ? 0.5F * edgeMax : 2.9F * sigma)
    let skipM = inset ? Vector2(srcR + (blur ? 3.6F * sigma : 0.5F * edgeMax))
      : Vector2(Max4(baseBox.Radii) + 1.5F * edgeMax)
    let dScale = 1.0F / (255.0F * MathF.Max(color.W, 0.004F))
    let samples = shadowSamples.AsSpan()
    let constY = dx.Y == 0.0F
    for y in box.Y ... box.Bottom {
      let sy = float32(y) + 0.5F
      var s = box.X
      var e = box.Right
      q.Span(sy, Vector2.Zero, q.Size, ref s, ref e)
      q.Span(sy, (inset ? baseO : srcO) - outset, (inset ? baseE : srcE) + outset, ref s, ref e)
      if e <= s { continue }
      let row = px.Slice(RowOff(y, s), e - s)
      var g0 = s
      var g1 = e
      q.Span(sy, (inset ? srcO : baseO) + skipM, (inset ? srcE : baseE) - skipM, ref g0, ref g1)
      ClipInterior(s, e, y, out var c0, out var c1)
      let phY = MathF.Floor(sy + dither.Y)
      let dY = (int32(phY) & 1) == 0 ? dy : -dy
      let dithY = phY * 0.00583715F
      var rVert = 0.0F
      var rCnt = 0
      if blur && constY && !src.Empty {
        let ly = q.Point(0.5F, sy).Y
        rVert = GaussSpan(ly - src.Y - src.Height, ly - src.Y, gScale)
        if src.Radii != Vector4.Zero { rCnt = ShadowSamples(src, ly, sigma, gScale, samples) }
      }
      for x in s ... e {
        if x >= g0 && x < g1 { continue }
        let clip = x >= c0 && x < c1 ? 1.0F : ClipCov(x, y)
        if clip <= 0.0F { continue }
        let loc = q.Point(float32(x) + 0.5F, sy)
        let phX = MathF.Floor(float32(x) + 0.5F + dither.X)
        let dX = (int32(phX) & 1) == 0 ? dx : -dx
        let bd = baseBox.Distance(loc.X, loc.Y)
        let be = ShadowEdge(baseBox, loc, bd, dX, dY, edgeMin)
        let bCov = Sat(inset ? 0.5F - bd / be : 1.5F + bd / be)
        if bCov <= 0.0F { continue }
        var cov = 0.0F
        if !src.Empty {
          let dist = src.Distance(loc.X, loc.Y)
          if !blur { cov = Sat(0.5F - dist / ShadowEdge(src, loc, dist, dX, dY, edgeMin)) }
          else if dist <= -3.6F * sigma { cov = 1.0F }
          else if dist < 2.9F * sigma {
            let cx = loc.X - src.X - halfW
            let vert = constY ? rVert : GaussSpan(loc.Y - src.Y - src.Height, loc.Y - src.Y, gScale)
            let horiz = GaussSpan(cx - halfW, cx + halfW, gScale)
            cov = horiz * vert
            if MathF.Abs(cx) >= halfW - 3.0F * sigma - srcR && src.Radii != Vector4.Zero {
              let n = constY ? rCnt : ShadowSamples(src, loc.Y, sigma, gScale, samples)
              for i in 0 ... n {
                let sp = samples[i]
                cov += (GaussSpan(cx - sp.Y, cx + sp.X, gScale) - horiz) * sp.Z
              }
            }
          }
        }
        if inset { cov = bCov * (1.0F - cov) }
        cov = Sat(cov + (Ign(phX, dithY) - 0.5F) * dScale)
        if !inset { cov *= bCov }
        SwBlend(ref row[x - s], color * (cov * clip))
      }
    }
  }
}

private func ExtentPx(rec LayerRecord) VulkanDamageRegion ->
  Dmg(int32(rec.OriginX), int32(rec.OriginY), int32(rec.ExtentWidth), int32(rec.ExtentHeight))

private func EdgeColor(in p SwPaint, e int32) Vector4 -> switch e {
  case 0: p.Color
  case 1: p.Right
  case 2: p.Bottom
  default: p.Left
}

private func RectBorderColor(pt Vector2, sz Vector2, in p SwPaint) Vector4 {
  let w = p.Edges
  let e = if w.X > 0.0F && pt.Y < w.X { 0 }
    else if w.Z > 0.0F && pt.Y >= sz.Y - w.Z { 2 }
    else if w.Y > 0.0F && pt.X >= sz.X - w.Y { 1 }
    else if w.W > 0.0F && pt.X < w.W { 3 }
    else { return Vector4.Zero }
  let ew = w[e]
  let hz = (e & 1) == 0
  let along = Vector4(pt.X, sz.X + pt.Y, sz.X + sz.Y + sz.X - pt.X,
    sz.X + sz.Y + sz.X + sz.Y - pt.Y)[e]
  let across = Vector4(pt.Y, sz.X - pt.X, sz.Y - pt.Y, pt.X)[e]
  let fp = p.Pattern.Footprint
  let aAa = MathF.Max(hz ? fp.X : fp.Y, 0.0001F)
  let cAa = MathF.Max(hz ? fp.Y : fp.X, 0.0001F)
  let pw = MathF.Max(ew, 0.0001F)
  let dashed = p.Pattern.Style == uint32(BorderStyle.Dashed)
  let per = pw * (dashed ? 6.0F : 3.0F)
  let coord = along % per
  let pat = if dashed { SwPattern.Dash(coord, per, pw * 3.0F, aAa) } else {
    let rad = MathF.Max(ew * 0.5F, 0.0001F)
    let ax = MathF.Abs(coord - rad)
    SwPattern.Dot(MathF.Min(ax, per - ax), across - ew * 0.5F, rad, MathF.Max(aAa, cAa))
  }
  return EdgeColor(in p, e) * (Sat(0.5F - (across - ew) / cAa) * pat)
}

private func NormShadow(box SwBox) SwBox {
  var res = box
  res.Radii = Vector4.Min(SwBox.Norm(box.Width, box.Height, box.Radii),
    Vector4(MathF.Min(box.Width, box.Height) * 0.5F))
  return res
}

private func ShadowEdge(b SwBox, p Vector2, d float32, dx Vector2, dy Vector2, minE float32) float32 ->
  MathF.Max(MathF.Abs(b.Distance(p.X + dx.X, p.Y + dx.Y) - d)
    + MathF.Abs(b.Distance(p.X + dy.X, p.Y + dy.Y) - d), minE)

private func GaussSpan(a float32, b float32, s float32) float32 -> Gauss(a, s) - Gauss(b, s)

@MethodImpl(MethodImplOptions.AggressiveInlining)
private func Gauss(dist float32, scale float32) float32 {
  let a = MathF.Abs(dist * scale) / 256.0F
  if a >= 4.25F { return dist < 0.0F ? 1.0F : 0.0F }
  let u = 1.0F / (1.0F + 0.3275911F * a)
  let c = 0.5F * u * (0.254829592F + u * (-0.284496736F + u * (1.421413741F
    + u * (-1.453152027F + u * 1.061405429F)))) * MathF.Exp(-a * a)
  return dist < 0.0F ? 1.0F - c : c
}

private func ShadowSamples(b SwBox, y float32, sigma float32, gScale float32,
  samples Span[Vector3]) int32 {
  let r = b.Radii
  let half = Vector2(b.Width, b.Height) * 0.5F
  let cy = y - b.Y - half.Y
  var count = 0
  for band in 0 ... 2 {
    let c = band == 0 ? Vector2(r.X, r.Y) : Vector2(r.W, r.Z)
    let br = MathF.Max(c.X, c.Y)
    let depth = half.Y - (band == 0 ? -cy : cy)
    let lo = MathF.Sqrt(Math.Clamp(depth - 3.0F * sigma, 0.0F, br))
    let hi = MathF.Sqrt(Math.Clamp(depth + 3.0F * sigma, 0.0F, br))
    if hi <= lo { continue }
    let steps = int32(Math.Clamp(MathF.Ceiling((hi - lo) * MathF.Sqrt(2.0F * br) / sigma), 2.0F, 8.0F))
    let step = (hi - lo) / float32(steps)
    var prev = Gauss(lo * lo - depth, gScale)
    for i in 0 ... steps {
      let mid = lo + (float32(i) + 0.5F) * step
      let end = lo + float32(i + 1) * step
      let next = Gauss(end * end - depth, gScale)
      let del = Vector2.Min(Vector2(mid * mid) - c, Vector2.Zero)
      samples[count] = Vector3(Vector2(half.X) - c
        + Vector2.SquareRoot(Vector2.Max(c * c - del * del, Vector2.Zero)), prev - next)
      count++
      prev = next
    }
  }
  return count
}

private func BlendLayerPx(dst uint32, src uint32, op float32, mode BlendMode) uint32 {
  let s = SwDecode(src)
  let d = SwDecode(dst)
  let sa = s.W * op
  let keep = 1.0F - sa
  if mode == BlendMode.Normal { return SwEncode(s * op + d * keep) }
  let ba = d.W
  let sv = Vector3(s.X, s.Y, s.Z)
  let dv = Vector3(d.X, d.Y, d.Z)
  let cs = Vector3.Min(sv / MathF.Max(s.W, 1.0F / 255.0F), Vector3.One)
  let cb = Vector3.Min(dv / MathF.Max(ba, 1.0F / 255.0F), Vector3.One)
  let bl = int32(mode) >= 12 ? BlendNonsep(cb, cs, mode)
    : Vector3(BlendSep(cb.X, cs.X, mode), BlendSep(cb.Y, cs.Y, mode), BlendSep(cb.Z, cs.Z, mode))
  return SwEncode(Vector4(sv * ((1.0F - ba) * op) + bl * (sa * ba) + dv * keep, sa + ba * keep))
}

private func BlendNonsep(cb Vector3, cs Vector3, mode BlendMode) Vector3 {
  let wt = Vector3(0.3F, 0.59F, 0.11F)
  let sl = Vector3.Dot(cs, wt)
  let dl = Vector3.Dot(cb, wt)
  let useSrc = mode == BlendMode.Hue || mode == BlendMode.Color
  let lum = mode == BlendMode.Luminosity ? sl : dl
  var diff = (useSrc ? cs : cb) - Vector3(useSrc ? sl : dl)
  if mode == BlendMode.Hue || mode == BlendMode.Saturation {
    let ss = Max3(cs.X, cs.Y, cs.Z) - Min3(cs.X, cs.Y, cs.Z)
    let ds = Max3(cb.X, cb.Y, cb.Z) - Min3(cb.X, cb.Y, cb.Z)
    let from = useSrc ? ss : ds
    diff *= from > 1e-20F ? (useSrc ? ds : ss) / from : 0.0F
  }
  let lo = Min3(diff.X, diff.Y, diff.Z)
  let hi = Max3(diff.X, diff.Y, diff.Z)
  let dn = lum + lo < 0.0F ? lum / MathF.Max(-lo, 1e-20F) : 1.0F
  let up = lum + hi > 1.0F ? (1.0F - lum) / MathF.Max(hi, 1e-20F) : 1.0F
  return Vector3(lum) + diff * MathF.Min(dn, up)
}

private func BlendSep(b float32, s float32, mode BlendMode) float32 -> switch mode {
  case BlendMode.Multiply: b * s
  case BlendMode.Screen: b + s - b * s
  case BlendMode.Darken: MathF.Min(b, s)
  case BlendMode.Lighten: MathF.Max(b, s)
  case BlendMode.Difference: MathF.Abs(b - s)
  case BlendMode.Exclusion: b + s - 2.0F * b * s
  case BlendMode.Overlay, BlendMode.HardLight: (mode == BlendMode.Overlay ? b : s) < 0.5F
    ? 2.0F * b * s : 1.0F - 2.0F * (1.0F - b) * (1.0F - s)
  case BlendMode.ColorDodge: s < 1.0F ? MathF.Min(1.0F, b / MathF.Max(1e-6F, 1.0F - s)) : 1.0F
  case BlendMode.ColorBurn: s < 1e-6F ? 0.0F
    : 1.0F - MathF.Min(1.0F, (1.0F - b) / MathF.Max(1e-6F, s))
  case BlendMode.SoftLight: {
    let d = b < 0.25F ? ((16.0F * b - 12.0F) * b + 4.0F) * b : MathF.Sqrt(b)
    s < 0.5F ? b - (1.0F - 2.0F * s) * b * (1.0F - b) : (2.0F * s - 1.0F) * (d - b) + b
  }
  default: s
}
