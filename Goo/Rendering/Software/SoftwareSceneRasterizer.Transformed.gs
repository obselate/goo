package Goo

import System
import System.Buffers
import System.Collections.Generic
import System.Numerics
import System.Runtime.CompilerServices
import System.Runtime.ExceptionServices
import System.Runtime.InteropServices
import System.Threading.Tasks

private data struct SwCacheEntry[TVal](Value TVal, Bytes int64, LastUse int64) { }

private sealed class SwLruCache[TKey, TVal](budget int64) {
  private let entries Dictionary[TKey, SwCacheEntry[TVal]] = Dictionary[TKey, SwCacheEntry[TVal]]()
  private let scratch List[TKey] = List[TKey]()
  private var bytes int64
  private var gen int64
  private var empty TVal

  internal func NextGen() { gen++ }

  internal func Clear() {
    entries.Clear()
    bytes = 0L
  }

  internal func TryGet(key TKey, out value TVal) bool {
    if !entries.TryGetValue(key, out var e) {
      value = empty
      return false
    }
    if e.LastUse != gen { entries[key] = SwCacheEntry[TVal](e.Value, e.Bytes, gen) }
    value = e.Value
    return true
  }

  internal func Add(key TKey, value TVal, size int64) bool {
    if size > budget { return false }
    if bytes + size > budget {
      let target = Math.Max(0L, budget - budget / 4L - size)
      scratch.Clear()
      for p in entries { if p.Value.LastUse < gen { scratch.Add(p.Key) } }
      for k in scratch {
        if bytes <= target { break }
        if entries.Remove(k, out var e) { bytes -= e.Bytes }
      }
      if bytes + size > budget { Clear() }
    }
    if entries.Remove(key, out var prev) { bytes -= prev.Bytes }
    entries[key] = SwCacheEntry[TVal](value, size, gen)
    bytes += size
    return true
  }
}

private shared class SwTaps {
  internal let Offsets []Vector2 = []Vector2{
    Vector2.UnitX, -Vector2.UnitX, Vector2.UnitY, -Vector2.UnitY,
    Vector2.One, Vector2(-1.0F, 1.0F), Vector2(1.0F, -1.0F), -Vector2.One,
  }
}

private func Sat(v float32) float32 -> Math.Clamp(v, 0.0F, 1.0F)
private func Max4(v Vector4) float32 -> MathF.Max(MathF.Max(v.X, v.Y), MathF.Max(v.Z, v.W))
private func Min3(a float32, b float32, c float32) float32 -> MathF.Min(MathF.Min(a, b), c)
private func Max3(a float32, b float32, c float32) float32 -> MathF.Max(MathF.Max(a, b), c)
private func Frac(v float32) float32 -> v - MathF.Floor(v)
private func Ign(px float32, py float32) float32 -> Frac(52.9829189F * Frac(px * 0.06711056F + py))
private func CeilPx(v float32) int32 -> int32(MathF.Ceiling(v - 0.5F))
private func ClampPx(v float32, lo int32, hi int32) int32 ->
  int32(Math.Clamp(MathF.Ceiling(v - 0.5F), float32(lo), float32(hi)))
private func SameReg(a VulkanDamageRegion, b VulkanDamageRegion) bool ->
  a.X == b.X && a.Y == b.Y && a.Width == b.Width && a.Height == b.Height
private func Dmg(x int32, y int32, w int32, h int32) VulkanDamageRegion ->
  VulkanDamageRegion{X: x, Y: y, Width: w, Height: h}
private func AxisAligned(tr Matrix3x2) bool -> tr.M12 == 0.0F && tr.M21 == 0.0F
private func SnapW(v float32) float32 ->
  v > 0.0F ? MathF.Max(MathF.Round(v, MidpointRounding.AwayFromZero), 1.0F) : 0.0F
private func PackCh(v float32, max float32) float32 -> float32(int32(Sat(v) * max + 0.5F)) / max

private func SwColorComp(value uint32, opacity float32) Vector4 {
  let c = int32(value)
  let a = Sat(float32(c & 255) / 255.0F * opacity)
  return Vector4(PackCh(float32((c >> 24) & 255) / 255.0F * a, 2047.0F),
    PackCh(float32((c >> 16) & 255) / 255.0F * a, 2047.0F),
    PackCh(float32((c >> 8) & 255) / 255.0F * a, 1023.0F), PackCh(a, 1023.0F))
}

@MethodImpl(MethodImplOptions.AggressiveInlining)
private func SwEncode(color Vector4) uint32 {
  let c = Vector4.Clamp(color, Vector4.Zero, Vector4.One) * 255.0F
  return (uint32(MathF.Round(c.W)) << 24) | (uint32(MathF.Round(c.X)) << 16)
    | (uint32(MathF.Round(c.Y)) << 8) | uint32(MathF.Round(c.Z))
}

@MethodImpl(MethodImplOptions.AggressiveInlining)
private func SwDecode(v uint32) Vector4 ->
  Vector4(float32((v >> 16) & 255u), float32((v >> 8) & 255u),
    float32(v & 255u), float32(v >> 24)) * (1.0F / 255.0F)

@MethodImpl(MethodImplOptions.AggressiveInlining)
private func SwBlend(ref px uint32, color Vector4) {
  if color.W >= 1.0F { px = SwEncode(color) }
  else if color != Vector4.Zero { px = SwEncode(color + SwDecode(px) * (1.0F - color.W)) }
}

private func SwResolveTr(frame SceneFrame, index int32, out scroll Vector2) Matrix3x2 {
  var v = Matrix3x2.Identity
  scroll = Vector2.Zero
  var cur = index
  while cur >= 0 {
    let r = frame.Transforms[cur]
    if r.IsScrollPlacement { scroll += Vector2(r.TX, r.TY) }
    else { v = v * Matrix3x2(r.A, r.B, r.C, r.D, r.TX, r.TY) }
    cur = r.ParentIndex
  }
  v.M31 -= scroll.X
  v.M32 -= scroll.Y
  return v
}

private func SwBoundsPx(b ConservativeBounds, centers bool) VulkanDamageRegion {
  let l = centers ? CeilPx(b.X) : int32(MathF.Floor(b.X))
  let t = centers ? CeilPx(b.Y) : int32(MathF.Floor(b.Y))
  let r = centers ? CeilPx(b.Right) : int32(MathF.Ceiling(b.Right))
  let bt = centers ? CeilPx(b.Bottom) : int32(MathF.Ceiling(b.Bottom))
  return Dmg(l, t, r - l, bt - t)
}

private func SwShadowQuad(v ShadowRecord, out exp float32) ConservativeBounds {
  let blurExt = v.Blur > 0.0F ? v.Blur * 2.0F + 2.0F : 0.0F
  exp = v.Inset ? MathF.Max(blurExt, MathF.Max(MathF.Abs(v.OffsetX), MathF.Abs(v.OffsetY)))
    : blurExt + MathF.Max(v.Spread, 0.0F)
  return ConservativeBounds{
    X: v.Bounds.X + v.OffsetX - exp, Y: v.Bounds.Y + v.OffsetY - exp,
    Width: v.Bounds.Width + exp * 2.0F, Height: v.Bounds.Height + exp * 2.0F,
  }
}

private func CombineSlug(h Vector2, v Vector2) float32 ->
  Sat(MathF.Max(MathF.Abs(h.X * h.Y + v.X * v.Y) / MathF.Max(h.Y + v.Y, 1.0F / 65536.0F),
    MathF.Min(MathF.Abs(h.X), MathF.Abs(v.X))))

private func SmoothStep(lo float32, hi float32, v float32) float32 {
  let t = Sat((v - lo) / (hi - lo))
  return t * t * (3.0F - 2.0F * t)
}

private func CurveCode(y0 float32, y1 float32, y2 float32) uint32 ->
  (0x2e74u >> int32((BitConverter.SingleToUInt32Bits(y0) >> 31)
    | ((BitConverter.SingleToUInt32Bits(y1) >> 30) & 2u)
    | ((BitConverter.SingleToUInt32Bits(y2) >> 29) & 4u))) & 0x0101u

private func SwBilinear(px []uint32, off int32, w int32, h int32, x float32, y float32) Vector4 {
  let sx = Math.Clamp(x, 0.0F, float32(w - 1))
  let sy = Math.Clamp(y, 0.0F, float32(h - 1))
  let ix = int32(sx)
  let iy = int32(sy)
  let r = Math.Min(w - 1, ix + 1)
  let top = off + iy * w
  let bot = off + Math.Min(h - 1, iy + 1) * w
  let u = sx - float32(ix)
  return Vector4.Lerp(
    Vector4.Lerp(SwDecode(px[top + ix]), SwDecode(px[top + r]), u),
    Vector4.Lerp(SwDecode(px[bot + ix]), SwDecode(px[bot + r]), u), sy - float32(iy))
}

private func IntersectPx(a VulkanDamageRegion, b VulkanDamageRegion) VulkanDamageRegion {
  let x = Math.Max(a.X, b.X)
  let y = Math.Max(a.Y, b.Y)
  let w = Math.Min(a.Right, b.Right) - x
  let h = Math.Min(a.Bottom, b.Bottom) - y
  return w > 0 && h > 0 ? Dmg(x, y, w, h) : VulkanDamageRegion{}
}

private func SwPixelSpan(p SoftwarePixelBuffer) Span[uint32] ->
  if let w = p.Words { w.AsSpan(0, p.Length) }
  else if let b = p.Bytes { MemoryMarshal.Cast[uint8, uint32](b.AsSpan(0, p.Length * 4)) }
  else { Span[uint32].Empty }

private func SwParallel(count int32, workers int32, body Action[int32]) {
  if count <= 1 || workers <= 1 {
    for i in 0 ... count { body.Invoke(i) }
    return
  }
  try { Parallel.For(0, count, ParallelOptions{MaxDegreeOfParallelism: workers}, body) }
  catch (ae AggregateException) {
    if ae.InnerExceptions.Count == 1 { ExceptionDispatchInfo.Capture(ae.InnerExceptions[0]).Throw() }
    rethrow
  }
}

private func CopyRows(src ReadOnlySpan[uint32], sStride int32, sOff int32, dst Span[uint32],
  dStride int32, dOff int32, w int32, h int32) {
  for r in 0 ... h { src.Slice(sOff + r * sStride, w).CopyTo(dst.Slice(dOff + r * dStride, w)) }
}

private sealed class SwLayerPool {
  internal const RootScratch int32 = 8
  internal const BlurCap int32 = 9
  internal const BlurHoriz int32 = 10
  private let slots [][]uint32 = [11][]uint32

  internal init() { for i in 0 ... 11 { slots[i] = Array.Empty[uint32]() } }

  internal func Acquire(slot int32, count int32) []uint32 {
    if count == 0 { return Array.Empty[uint32]() }
    let buf = slots[slot]
    if buf.Length >= count { return buf }
    if buf.Length > 0 { ArrayPool[uint32].Shared.Return(buf) }
    slots[slot] = ArrayPool[uint32].Shared.Rent(count)
    return slots[slot]
  }

  internal func EndFrame() {
    for i in 0 ... slots.Length {
      if slots[i].Length == 0 { continue }
      ArrayPool[uint32].Shared.Return(slots[i])
      slots[i] = Array.Empty[uint32]()
    }
  }
}

private sealed class SwBlur {
  private let kernelX []Vector2 = [9]Vector2
  private let kernelY []Vector2 = [9]Vector2
  private let rowOffA []int32 = [9]int32
  private let rowOffB []int32 = [9]int32
  private let rowFrac []float32 = [9]float32
  private let rowWeight []float32 = [9]float32
  private var xTapIndex []int32 = Array.Empty[int32]()
  private var xTapFrac []float32 = Array.Empty[float32]()
  private var mipRow []Vector4 = Array.Empty[Vector4]()
  private var countY int32
  private var pixels []uint32 = Array.Empty[uint32]()
  private var horizontal []uint32 = Array.Empty[uint32]()
  private var hStart int32
  private var hCount int32
  private var sigma Vector2
  private var mipH int32
  private var scaleY float32
  private var rangeY Vector2
  internal var Capture VulkanDamageRegion
  internal var Area VulkanDamageRegion
  internal var Record BackdropBlurRecord

  internal func CaptureSpan() Span[uint32] -> Span[uint32](pixels, 0, Capture.Width * Capture.Height)
  internal func HorizontalSpan() Span[Vector4] ->
    MemoryMarshal.Cast[uint32, Vector4](Span[uint32](horizontal, 0, hCount))

  internal func Release() {
    pixels = Array.Empty[uint32]()
    horizontal = Array.Empty[uint32]()
  }

  internal func Prepare(rec BackdropBlurRecord, ext VulkanDamageRegion, dpi Vector2,
    pool SwLayerPool) VulkanDamageRegion {
    Record = rec
    Capture = VulkanDamageRegion{}
    Area = IntersectPx(ext, SwBoundsPx(rec.Bounds, true))
    sigma = dpi * rec.Sigma
    if Area.IsEmpty || rec.Opacity <= 0.0F || (sigma.X <= 0.05F && sigma.Y <= 0.05F) { return Capture }
    Capture = IntersectPx(ext, Dmg(int32(rec.OriginX), int32(rec.OriginY),
      int32(rec.ExtentWidth), int32(rec.ExtentHeight)))
    if Capture.IsEmpty {
      Capture = Dmg(Math.Clamp(int32(MathF.Floor(rec.Bounds.X)), ext.X, ext.Right - 1),
        Math.Clamp(int32(MathF.Floor(rec.Bounds.Y)), ext.Y, ext.Bottom - 1), 1, 1)
    }
    let n = checked(Capture.Width * Capture.Height + ((Capture.Width + 1) >> 1) * ((Capture.Height + 1) >> 1))
    pixels = pool.Acquire(SwLayerPool.BlurCap, n)
    return Capture
  }

  internal func Build(pool SwLayerPool) {
    let bw = Capture.Width < 16 ? Capture.Width : (Capture.Width + 15) & ~15
    let bh = Capture.Height < 16 ? Capture.Height : (Capture.Height + 15) & ~15
    let s2 = sigma * sigma
    var v = Vector2.Zero
    var level = 0
    var scale = 1
    while level + 1 < 5 && (bw > scale || bh > scale) {
      if MathF.Max(MathF.Sqrt(s2.X - v.X), MathF.Sqrt(s2.Y - v.Y)) / float32(scale) <= 1.45F { break }
      let step = 0.75F * float32(scale * scale)
      if v.X + step > s2.X && v.Y + step > s2.Y { break }
      v = Vector2.Min(s2, v + Vector2(step))
      level++
      scale *= 2
    }
    let cntX = Kernel(MathF.Sqrt(s2.X - v.X) / float32(scale), kernelX)
    countY = Kernel(MathF.Sqrt(s2.Y - v.Y) / float32(scale), kernelY)
    let ts = Vector2(float32(Math.Max(1, bw >> level)) / float32(bw),
      float32(Math.Max(1, bh >> level)) / float32(bh))
    let hs = Vector2(float32(scale) * 0.5F)
    let minS = ts * hs - Vector2(0.5F)
    let maxS = Vector2.Max(minS,
      (Vector2(float32(Capture.Width), float32(Capture.Height)) - hs) * ts - Vector2(0.5F))
    for i in 1 ... cntX { kernelX[i].X *= float32(scale) * ts.X }
    for i in 1 ... countY { kernelY[i].X *= float32(scale) * ts.Y }
    scaleY = ts.Y
    rangeY = Vector2(minS.Y, maxS.Y)
    var mipOff = 0
    var mipW = Capture.Width
    mipH = Capture.Height
    let alt = mipW * mipH
    for next in 1 ... (level + 1) {
      let nw = Math.Max(1, bw >> next)
      let nh = Math.Max(1, bh >> next)
      let w = Math.Min(nw, (Capture.Width + (1 << next) - 1) >> next)
      let h = Math.Min(nh, (Capture.Height + (1 << next) - 1) >> next)
      let r = Vector2(float32(Math.Max(1, bw >> (next - 1))) / float32(nw),
        float32(Math.Max(1, bh >> (next - 1))) / float32(nh))
      let dst = mipOff == 0 ? alt : 0
      for y in 0 ... h {
        let sy = (float32(y) + 0.5F) * r.Y - 0.5F
        for x in 0 ... w {
          let sx = (float32(x) + 0.5F) * r.X - 0.5F
          let sum = SwBilinear(pixels, mipOff, mipW, mipH, sx - 0.75F, sy - 0.75F)
            + SwBilinear(pixels, mipOff, mipW, mipH, sx + 0.75F, sy - 0.75F)
            + SwBilinear(pixels, mipOff, mipW, mipH, sx - 0.75F, sy + 0.75F)
            + SwBilinear(pixels, mipOff, mipW, mipH, sx + 0.75F, sy + 0.75F)
          pixels[dst + y * w + x] = SwEncode(sum * 0.25F)
        }
      }
      mipOff = dst
      mipW = w
      mipH = h
    }
    let reach = countY > 1 ? kernelY[countY - 2].X : 0.0F
    let top = int32(ClampTap(TapPos(Area.Y - Capture.Y, ts.Y) - reach, rangeY, mipH))
    let bot = Math.Min(mipH, int32(ClampTap(TapPos(Area.Bottom - 1 - Capture.Y, ts.Y) + reach, rangeY, mipH)) + 2)
    hStart = top
    hCount = checked(Area.Width * (bot - top) * 4)
    horizontal = pool.Acquire(SwLayerPool.BlurHoriz, hCount)
    let vals = HorizontalSpan()
    let rangeX = Vector2(minS.X, maxS.X)
    let needTaps = Area.Width * cntX
    if xTapIndex.Length < needTaps {
      xTapIndex = [needTaps]int32
      xTapFrac = [needTaps]float32
    }
    if mipRow.Length < mipW + 1 { mipRow = [mipW + 1]Vector4 }
    let xDelta0 = Area.X - Capture.X
    for x in 0 ... Area.Width {
      let center = TapPos(x + xDelta0, ts.X)
      let baseTap = x * cntX
      for i in 0 ... cntX {
        let pos = ClampTap(center + kernelX[i].X, rangeX, mipW)
        let t = int32(pos)
        xTapIndex[baseTap + i] = t
        xTapFrac[baseTap + i] = pos - float32(t)
      }
    }
    let areaW = Area.Width
    for y in top ... bot {
      let row = mipOff + y * mipW
      for mx in 0 ... mipW { mipRow[mx] = SwDecode(pixels[row + mx]) }
      mipRow[mipW] = mipRow[mipW - 1]
      let dstRow = (y - top) * areaW
      for x in 0 ... areaW {
        let baseTap = x * cntX
        var c = Vector4.Zero
        for i in 0 ... cntX {
          let t = xTapIndex[baseTap + i]
          let f = xTapFrac[baseTap + i]
          let a = mipRow[t]
          c += (f > 0.0F ? a + (mipRow[t + 1] - a) * f : a) * kernelX[i].Y
        }
        vals[dstRow + x] = c
      }
    }
  }

  internal func PrepareVerticalRow(y int32) {
    let center = TapPos(y - Capture.Y, scaleY)
    let areaW = Area.Width
    for i in 0 ... countY {
      let pos = ClampTap(center + kernelY[i].X, rangeY, mipH)
      let t = int32(pos)
      let f = pos - float32(t)
      let off = (t - hStart) * areaW
      rowOffA[i] = off
      rowOffB[i] = f > 0.0F ? off + areaW : off
      rowFrac[i] = f
      rowWeight[i] = kernelY[i].Y
    }
  }

  @MethodImpl(MethodImplOptions.AggressiveInlining)
  internal func SampleVerticalPrepared(vals Span[Vector4], x int32) Vector4 {
    var c = Vector4.Zero
    for i in 0 ... countY {
      let a = vals[rowOffA[i] + x]
      let f = rowFrac[i]
      c += (f > 0.0F ? a + (vals[rowOffB[i] + x] - a) * f : a) * rowWeight[i]
    }
    return c
  }

  shared {
    private func TapPos(delta int32, scale float32) float32 -> (float32(delta) + 0.5F) * scale - 0.5F
    private func ClampTap(v float32, rng Vector2, ext int32) float32 ->
      Math.Clamp(Math.Clamp(v, rng.X, rng.Y), 0.0F, float32(ext - 1))

    private func Kernel(sigma float32, k []Vector2) int32 {
      k[0] = Vector2(0.0F, 1.0F)
      if sigma <= 0.05F { return 1 }
      var count = 1
      var ratio = MathF.Exp(-0.5F / (sigma * sigma))
      let step = ratio * ratio
      var w = 1.0F
      var total = 1.0F
      var near = 1
      while float32(near) <= MathF.Min(sigma * 3.0F, 8.0F) {
        let a = w * ratio
        w = a * ratio * step
        ratio *= step * step
        let pair = a + w
        if pair <= 0.0F { break }
        let off = (float32(near) * a + float32(near + 1) * w) / pair
        k[count] = Vector2(off, pair)
        k[count + 1] = Vector2(-off, pair)
        count += 2
        total += 2.0F * pair
        near += 2
      }
      for i in 0 ... count { k[i].Y /= total }
      return count
    }
  }
}

private struct SwQuad {
  internal let Transform Matrix3x2
  internal let Inverse Matrix3x2
  internal let Size Vector2
  internal let Valid bool
  private let axisScale Vector2

  internal init(bounds ConservativeBounds, tr Matrix3x2) {
    Size = Vector2(bounds.Width, bounds.Height)
    var loc = tr
    loc.Translation = Vector2.Transform(Vector2(bounds.X, bounds.Y), tr)
    let snap = 2e-7F
    if MathF.Abs(loc.M11) <= snap * MathF.Abs(loc.M12) && MathF.Abs(loc.M22) <= snap * MathF.Abs(loc.M21) {
      loc.M11 = 0.0F
      loc.M22 = 0.0F
    } else if MathF.Abs(loc.M12) <= snap * MathF.Abs(loc.M11) && MathF.Abs(loc.M21) <= snap * MathF.Abs(loc.M22) {
      loc.M12 = 0.0F
      loc.M21 = 0.0F
    }
    Transform = loc
    let inv = Matrix3x2.Invert(loc, out var inverse)
    Valid = !bounds.IsEmpty && inv
    Inverse = inverse
    let cross = MathF.Abs(inverse.M12) + MathF.Abs(inverse.M21)
    let diag = MathF.Abs(inverse.M11) + MathF.Abs(inverse.M22)
    axisScale = inv && cross <= 0.0001F * diag ? Vector2.One
      / Vector2(Vector2(inverse.M11, inverse.M21).Length(), Vector2(inverse.M12, inverse.M22).Length())
      : Vector2.Zero
  }

  internal prop Dx Vector2 { get -> Vector2(Inverse.M11, Inverse.M12) }
  internal prop Dy Vector2 { get -> Vector2(Inverse.M21, Inverse.M22) }
  internal prop Footprint Vector2 { get -> Vector2.Abs(Dx) + Vector2.Abs(Dy) }
  internal func Point(x float32, y float32) Vector2 -> Vector2.Transform(Vector2(x, y), Inverse)

  internal func Bounds(lo Vector2, hi Vector2, out start Vector2, out end Vector2) {
    let a = Vector2.Transform(lo, Transform)
    let b = Vector2.Transform(Vector2(hi.X, lo.Y), Transform)
    let c = Vector2.Transform(Vector2(lo.X, hi.Y), Transform)
    let d = Vector2.Transform(hi, Transform)
    start = Vector2.Min(Vector2.Min(a, b), Vector2.Min(c, d))
    end = Vector2.Max(Vector2.Max(a, b), Vector2.Max(c, d))
  }

  internal func Span(y float32, lo Vector2, hi Vector2, ref start int32, ref end int32) {
    let o = Point(0.5F, y)
    var l = float32(start)
    var r = float32(end - 1)
    if lo.X > hi.X || lo.Y > hi.Y || !Restrict(o.X, Dx.X, lo.X, hi.X, ref l, ref r)
      || !Restrict(o.Y, Dx.Y, lo.Y, hi.Y, ref l, ref r) {
      end = start
      return
    }
    start = int32(MathF.Ceiling(l))
    end = int32(MathF.Floor(r)) + 1
  }

  internal func Coverage(pt Vector2, size Vector2, radii Vector4) float32 {
    if size.X <= 0.0F || size.Y <= 0.0F { return 0.0F }
    if axisScale.X > 0.0F { return SwBox.AxisCov(pt, size, axisScale, radii) }
    let c = pt - size * 0.5F
    let r = c.X < 0.0F ? (c.Y < 0.0F ? radii.X : radii.W) : (c.Y < 0.0F ? radii.Y : radii.Z)
    let q = Vector2.Abs(c) - size * 0.5F + Vector2(r)
    let pos = Vector2.Max(q, Vector2.Zero)
    let len = pos.Length()
    let dist = r - len - MathF.Min(MathF.Max(q.X, q.Y), 0.0F)
    let n = (len > 0.0F ? pos / len : (q.X > q.Y ? Vector2.UnitX : Vector2.UnitY)) *
      Vector2(c.X < 0.0F ? -1.0F : 1.0F, c.Y < 0.0F ? -1.0F : 1.0F)
    let g = Vector2.Abs(Vector2(Vector2.Dot(n, Dx), Vector2.Dot(n, Dy)))
    let w = g.Length()
    if w < 0.0001F { return dist >= 0.0F ? 1.0F : 0.0F }
    let major = MathF.Max(g.X, g.Y)
    let minor = MathF.Max(MathF.Min(g.X, g.Y), 1e-6F * w)
    let off = MathF.Abs(dist)
    if off <= (major - minor) * 0.5F { return 0.5F + dist / major }
    let tail = MathF.Max((major + minor) * 0.5F - off, 0.0F)
    let area = tail * tail / (2.0F * major * minor)
    return dist > 0.0F ? 1.0F - area : area
  }
}

private func Restrict(o float32, step float32, minV float32, maxV float32,
  ref l float32, ref r float32) bool {
  if step == 0.0F { return o >= minV && o <= maxV }
  let a = (minV - o) / step
  let b = (maxV - o) / step
  l = MathF.Max(l, MathF.Min(a, b))
  r = MathF.Min(r, MathF.Max(a, b))
  return r >= l
}

private struct SwBox {
  internal var X float32
  internal var Y float32
  internal var Width float32
  internal var Height float32
  internal var Radii Vector4

  internal prop Empty bool { get -> Width <= 0.0F || Height <= 0.0F }

  internal func Inset(l float32, t float32, r float32, b float32, radii Vector4) SwBox ->
    SwBox{X: X + l, Y: Y + t, Width: Width - l - r, Height: Height - t - b,
      Radii: Norm(Width - l - r, Height - t - b, radii)}

  internal func Distance(px float32, py float32) float32 {
    let x = px - X - Width * 0.5F
    let y = py - Y - Height * 0.5F
    let r = x < 0.0F ? (y < 0.0F ? Radii.X : Radii.W) : (y < 0.0F ? Radii.Y : Radii.Z)
    let q = Vector2(MathF.Abs(x) - Width * 0.5F + r, MathF.Abs(y) - Height * 0.5F + r)
    return Vector2.Max(q, Vector2.Zero).Length() + MathF.Min(MathF.Max(q.X, q.Y), 0.0F) - r
  }

  shared {
    internal func Local(w float32, h float32, radii Vector4) SwBox ->
      SwBox{Width: w, Height: h, Radii: radii}

    internal func AxisCov(pt Vector2, size Vector2, scale Vector2, radii Vector4) float32 {
      let e = Vector2.Max(Vector2(0.5F) / scale, Vector2(0.0001F))
      let o = Vector2.Min(
        Vector2.Clamp(Vector2(0.5F) + Vector2.Min(pt, size - pt) / (2.0F * e), Vector2.Zero, Vector2.One),
        size / (2.0F * e))
      if o.X <= 0.0F || o.Y <= 0.0F { return 0.0F }
      if radii == Vector4.Zero { return o.X * o.Y }
      let cut = Cut(-pt.X, -pt.Y, radii.X, e.X, e.Y)
        + Cut(pt.X - size.X, -pt.Y, radii.Y, e.X, e.Y)
        + Cut(pt.X - size.X, pt.Y - size.Y, radii.Z, e.X, e.Y)
        + Cut(-pt.X, pt.Y - size.Y, radii.W, e.X, e.Y)
      return Sat(o.X * o.Y - cut / (4.0F * e.X * e.Y))
    }

    internal func LinearFade(x float32, y float32, w float32, h float32, r Vector4) float32 ->
      (r.W > 0.0F ? Sat(x / r.W) : 1.0F) * (r.X > 0.0F ? Sat(y / r.X) : 1.0F) *
        (r.Y > 0.0F ? Sat((w - x) / r.Y) : 1.0F) * (r.Z > 0.0F ? Sat((h - y) / r.Z) : 1.0F)

    internal func Norm(w float32, h float32, src Vector4) Vector4 {
      let r = Vector4.Max(src, Vector4.Zero)
      let x = MathF.Max(r.X + r.Y, r.W + r.Z)
      let y = MathF.Max(r.X + r.W, r.Y + r.Z)
      return r * MathF.Min(x > w && x > 0.0F ? w / x : 1.0F, y > h && y > 0.0F ? h / y : 1.0F)
    }

    private func Cut(x float32, y float32, r float32, ex float32, ey float32) float32 {
      if r <= 0.0F || x + r + ex <= 0.0F || y + r + ey <= 0.0F { return 0.0F }
      let x0 = Math.Clamp(x + r - ex, 0.0F, r)
      let x1 = Math.Clamp(x + r + ex, 0.0F, r)
      let y0 = Math.Clamp(y + r - ey, 0.0F, r)
      let y1 = Math.Clamp(y + r + ey, 0.0F, r)
      let area = (x1 - x0) * (y1 - y0)
      if x1 <= x0 || y1 <= y0 || x1 * x1 + y1 * y1 <= r * r { return 0.0F }
      if x0 * x0 + y0 * y0 >= r * r { return area }
      let a = Math.Clamp(MathF.Sqrt((r - y1) * (r + y1)), x0, x1)
      let b = Math.Clamp(MathF.Sqrt((r - y0) * (r + y0)), x0, x1)
      let ah = MathF.Sqrt((r - a) * (r + a))
      let bh = MathF.Sqrt((r - b) * (r + b))
      let ang = 2.0F * MathF.Asin(MathF.Min(
        Vector2(b - a, ah - bh).Length() / MathF.Max(2.0F * r, 1e-6F), 1.0F))
      let sq = ang * ang
      let seg = r * r * ang * sq / 12.0F * (1.0F - sq / 20.0F + sq * sq / 840.0F)
      return area - ((y1 - y0) * (a - x0) + (b - a) * ((ah + bh) * 0.5F - y0) + seg)
    }
  }
}

private struct SwPattern {
  internal let Style uint32
  internal let Footprint Vector2
  private let inset Vector2
  private let extent Vector2
  private let rx Vector4
  private let ry Vector4
  private let sides Vector4
  private let starts Vector4
  private let period float32

  internal init(style uint32, box SwBox, widths Vector4, footprint Vector2) {
    Style = style
    Footprint = footprint
    inset = Vector2(widths.W, widths.X) * 0.5F
    extent = Vector2.Max(Vector2(box.Width, box.Height) - inset - Vector2(widths.Y, widths.Z) * 0.5F, Vector2.Zero)
    rx = Vector4.Max(box.Radii - Vector4(widths.W, widths.Y, widths.Y, widths.W) * 0.5F, Vector4.Zero)
    ry = Vector4.Max(box.Radii - Vector4(widths.X, widths.X, widths.Z, widths.Z) * 0.5F, Vector4.Zero)
    for c in 0 ... 4 {
      if MathF.Min(rx[c], ry[c]) <= 0.0F {
        rx[c] = 0.0F
        ry[c] = 0.0F
      }
    }
    sides = Vector4.Max(Vector4(extent.X - rx.X - rx.Y, extent.Y - ry.Y - ry.Z,
      extent.X - rx.Z - rx.W, extent.Y - ry.W - ry.X), Vector4.Zero)
    let q = MathF.PI * 0.5F
    let arcs = Vector4(Arc(Vector2(rx.X, ry.X), q), Arc(Vector2(ry.Y, rx.Y), q),
      Arc(Vector2(rx.Z, ry.Z), q), Arc(Vector2(ry.W, rx.W), q))
    let s1 = sides.X + arcs.Y
    let s2 = s1 + sides.Y + arcs.Z
    starts = Vector4(0.0F, s1, s2, s2 + sides.Z + arcs.W)
    let perim = Vector4.Dot(sides + arcs, Vector4.One)
    let target = MathF.Max(Max4(widths), 0.0001F) * (Style == uint32(BorderStyle.Dashed) ? 6.0F : 3.0F)
    period = MathF.Max(perim / MathF.Max(MathF.Round(perim / target), 1.0F), 0.0001F)
  }

  internal func Coverage(point Vector2, w float32) float32 {
    let p = point - inset
    let c = if p.X < rx.X && p.Y < ry.X { 0 }
      else if p.X > extent.X - rx.Y && p.Y < ry.Y { 1 }
      else if p.X > extent.X - rx.Z && p.Y > extent.Y - ry.Z { 2 }
      else if p.X < rx.W && p.Y > extent.Y - ry.W { 3 }
      else { -1 }
    var along float32
    var across float32
    var n Vector2
    if c >= 0 && rx[c] > 0.0F {
      let axes = Vector2(rx[c], ry[c])
      let sx = (c == 0 || c == 3) ? -1.0F : 1.0F
      let sy = c < 2 ? -1.0F : 1.0F
      let loc = Vector2.Abs(p - Vector2(sx < 0.0F ? axes.X : extent.X - axes.X,
        sy < 0.0F ? axes.Y : extent.Y - axes.Y))
      let q = MathF.PI * 0.5F
      var ang = MathF.Atan2(loc.Y / axes.Y, loc.X / axes.X)
      for i in 0 ... 4 {
        let rad = Vector2(MathF.Cos(ang), MathF.Sin(ang))
        let tan = axes * Vector2(-rad.Y, rad.X)
        let del = axes * rad - loc
        let curv = Vector2.Dot(tan, tan) - Vector2.Dot(del, axes * rad)
        ang = Math.Clamp(ang - Vector2.Dot(del, tan) / MathF.Max(curv, 0.0001F), 0.0F, q)
      }
      let rad = Vector2(MathF.Cos(ang), MathF.Sin(ang))
      let outw = Vector2.Normalize(rad / axes)
      n = outw * Vector2(sx, sy)
      across = Vector2.Dot(loc - axes * rad, Vector2.Abs(outw))
      let prev = (c + 3) & 3
      along = starts[prev] + sides[prev]
        + ((c & 1) == 0 ? Arc(axes, ang) : Arc(Vector2(axes.Y, axes.X), q - ang))
    } else {
      let d = Vector4(p.Y, extent.X - p.X, extent.Y - p.Y, p.X)
      let s = d.X <= d.Y && d.X <= d.Z && d.X <= d.W ? 0
        : (d.Y <= d.Z && d.Y <= d.W ? 1 : (d.Z <= d.W ? 2 : 3))
      let coord = Vector4(p.X - rx.X, p.Y - ry.Y, extent.X - rx.Z - p.X, extent.Y - ry.W - p.Y)[s]
      along = starts[s] + Math.Clamp(coord, 0.0F, sides[s])
      across = -d[s]
      n = (s & 1) == 0 ? Vector2.UnitY : Vector2.UnitX
    }
    let coord = Frac(along / period) * period
    let absN = Vector2.Abs(n)
    let alongAa = MathF.Max(Vector2.Dot(Vector2(absN.Y, absN.X), Footprint), 0.0001F)
    return Style == uint32(BorderStyle.Dashed) ? Dash(coord, period, period * 0.5F, alongAa)
      : Dot(MathF.Min(coord, period - coord), across, MathF.Max(w, 0.0001F) * 0.5F,
          MathF.Max(alongAa, Vector2.Dot(absN, Footprint)))
  }

  shared {
    private func Arc(r Vector2, ang float32) float32 {
      var sum = 0.0F
      for i in 0 ... 9 {
        let t = ang * float32(i) / 8.0F
        sum += (r * Vector2(MathF.Sin(t), MathF.Cos(t))).Length() *
          (i == 0 || i == 8 ? 1.0F : ((i & 1) == 0 ? 2.0F : 4.0F))
      }
      return sum * ang / 24.0F
    }

    internal func Dash(coord float32, per float32, end float32, aa float32) float32 ->
      MathF.Max(1.0F - SmoothStep(end - aa, end + aa, coord), SmoothStep(per - aa, per, coord))

    internal func Dot(axial float32, across float32, r float32, aa float32) float32 ->
      1.0F - SmoothStep(r - aa, r + aa, Vector2(axial, across).Length())
  }
}
