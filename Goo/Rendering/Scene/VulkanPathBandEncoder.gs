package Goo

import System
import System.Collections.Generic
import System.Runtime.InteropServices
import System.Threading

@StructLayout(LayoutKind.Sequential)
internal data struct PathAnalyticHeader(
  Format uint32, FillRuleMask uint32, HorizontalBandCount uint32, VerticalBandCount uint32,
  HorizontalCurveIndexCount uint32, VerticalCurveIndexCount uint32, CurveCount uint32,
  MetricWordOffset uint32, MinimumX float32, MinimumY float32, MaximumX float32, MaximumY float32)

@StructLayout(LayoutKind.Sequential)
internal data struct PathAnalyticBand(
  Minimum float32, Maximum float32, Split float32,
  ForwardStart uint32, ForwardCount uint32, ReverseStart uint32, ReverseCount uint32, Flags uint32)

@StructLayout(LayoutKind.Sequential)
internal data struct PathAnalyticCurve(
  X0 float32, Y0 float32, CX float32, CY float32,
  X1 float32, Y1 float32, Flags uint32, ContourStart uint32)

internal sealed class PathBandEncoding {
  internal const CurveFlagSyntheticClose uint32 = 8u

  shared {
    private var nextEncodingId int64
    internal let Empty PathBandEncoding = PathBandEncoding(1uL)
  }

  private let encodingId uint64
  private var header PathAnalyticHeader
  private var words []uint32 = []uint32{}
  private var wordCount int32
  private var geometryRevision uint64
  internal var StrokeCapable bool

  internal init(revision uint64) {
    encodingId = uint64(Interlocked.Increment(ref nextEncodingId))
    geometryRevision = revision == 0uL ? 1uL : revision
  }

  internal prop EncodingId uint64 { get -> encodingId }
  internal prop MinimumX float32 { get -> header.MinimumX }
  internal prop MinimumY float32 { get -> header.MinimumY }
  internal prop MaximumX float32 { get -> header.MaximumX }
  internal prop MaximumY float32 { get -> header.MaximumY }
  internal prop Bounds ConservativeBounds {
    get -> ConservativeBounds{
      X: header.MinimumX, Y: header.MinimumY,
      Width: header.MaximumX - header.MinimumX, Height: header.MaximumY - header.MinimumY,
    }
  }
  internal prop Header PathAnalyticHeader { get -> header }
  internal prop Words []uint32 { get -> words }
  internal prop WordCount int32 { get -> wordCount }
  internal prop FillRuleMask uint32 { get -> header.FillRuleMask }
  internal prop GeometryRevision uint64 { get -> geometryRevision }
  internal prop HorizontalBandCount int32 { get -> int32(header.HorizontalBandCount) }
  internal prop VerticalBandCount int32 { get -> int32(header.VerticalBandCount) }
  internal prop HorizontalCurveIndexCount int32 { get -> int32(header.HorizontalCurveIndexCount) }
  internal prop VerticalCurveIndexCount int32 { get -> int32(header.VerticalCurveIndexCount) }
  internal prop CurveCount int32 { get -> int32(header.CurveCount) }
  internal prop ByteCount int64 { get -> int64(wordCount) * 4L }

  internal func Rebuild(
    minX float32, minY float32, maxX float32, maxY float32,
    hBands ReadOnlySpan[PathAnalyticBand], vBands ReadOnlySpan[PathAnalyticBand],
    hIdx ReadOnlySpan[uint32], vIdx ReadOnlySpan[uint32], curves ReadOnlySpan[PathAnalyticCurve],
    revision uint64, strokeCapable bool) {
    StrokeCapable = strokeCapable
    geometryRevision = revision == 0uL ? 1uL : revision
    let cc = curves.Length
    let curveEnd = 12 + (hBands.Length + vBands.Length + cc) * 8 + hIdx.Length + vIdx.Length
    let hasMetrics = strokeCapable && cc > 0
    header = PathAnalyticHeader(0u, 3u, uint32(hBands.Length), uint32(vBands.Length),
      uint32(hIdx.Length), uint32(vIdx.Length), uint32(cc), uint32(hasMetrics ? curveEnd : 0),
      minX, minY, maxX, maxY)
    let req = curveEnd + (hasMetrics ? cc * 2 + 2 : 0)
    if req > words.Length { words = [ArrayGrowthCapacity(words.Length, req, req)]uint32 }
    wordCount = req
    var o = 0
    AppendCast(ref o, MemoryMarshal.CreateReadOnlySpan[PathAnalyticHeader](in header, 1))
    AppendCast(ref o, hBands)
    AppendCast(ref o, vBands)
    AppendWords(ref o, hIdx)
    AppendWords(ref o, vIdx)
    AppendCast(ref o, curves)
    if !hasMetrics { return }
    let ext = Math.Max(float64(maxX) - float64(minX), float64(maxY) - float64(minY))
    let norm = float32(ext > 0.0 ? Math.Min(ext, float64(Single.MaxValue)) : 1.0)
    words[curveEnd] = BitConverter.SingleToUInt32Bits(norm)
    var prefix = 0.0
    for i in 0 ... cc {
      let v = curves[i]
      let len = (v.Flags & CurveFlagSyntheticClose) != 0u ? 0.0
        : PathCurves.QuadraticArcLength(float64(v.X0), float64(v.Y0), float64(v.CX), float64(v.CY),
          float64(v.X1), float64(v.Y1)) / float64(norm)
      words[curveEnd + 1 + i * 2] = BitConverter.SingleToUInt32Bits(float32(prefix))
      words[curveEnd + 2 + i * 2] = BitConverter.SingleToUInt32Bits(float32(len))
      prefix += len
    }
    words[curveEnd + 1 + cc * 2] = BitConverter.SingleToUInt32Bits(float32(prefix))
  }

  internal func Reset(revision uint64) {
    header = PathAnalyticHeader{}
    geometryRevision = revision == 0uL ? 1uL : revision
    wordCount = 0
  }

  internal func Supports(fillRule FillRule) bool ->
    (header.FillRuleMask & (fillRule == FillRule.EvenOdd ? 2u : 1u)) != 0u

  internal func GetCurve(
    index int32, out x0 float32, out y0 float32, out cx float32, out cy float32,
    out x1 float32, out y1 float32, out flags uint32) {
    let o = 12 + int32(header.HorizontalBandCount + header.VerticalBandCount) * 8
      + int32(header.HorizontalCurveIndexCount + header.VerticalCurveIndexCount) + index * 8
    let c = MemoryMarshal.Cast[uint32, PathAnalyticCurve](MemoryExtensions.AsSpan(words, o, 8))[0]
    x0 = c.X0
    y0 = c.Y0
    cx = c.CX
    cy = c.CY
    x1 = c.X1
    y1 = c.Y1
    flags = c.Flags
  }

  private func AppendCast[T struct](ref o int32, values ReadOnlySpan[T]) ->
    AppendWords(ref o, MemoryMarshal.Cast[T, uint32](values))

  private func AppendWords(ref o int32, values ReadOnlySpan[uint32]) {
    if values.Length == 0 { return }
    values.CopyTo(MemoryExtensions.AsSpan(words, o, values.Length))
    o += values.Length
  }
}

private struct SceneSubBandSlot {
  internal var Lo float32
  internal var Hi float32
  internal var Count int32
  internal var FwdStart int32
  internal var FwdOff int32
  internal var RevOff int32
  internal var SplitMin float32
  internal var SplitMax float32
}

private data struct SceneSubBandCand(
  Index uint32, Near float32, Far float32, BandStart int32, BandEnd int32)

private data struct SceneSubCurveBox(MinX float32, MinY float32, MaxX float32, MaxY float32)

private func lessCand(a SceneSubBandCand, b SceneSubBandCand, rev bool) bool {
  let (p0, p1, s0, s1) = rev ? (b.Far, a.Far, a.Near, b.Near) : (a.Near, b.Near, b.Far, a.Far)
  return p0 != p1 ? p0 < p1 : s0 != s1 ? s0 < s1 : a.Index < b.Index
}

private func sortCands(arr []SceneSubBandCand, lo int32, hi int32, rev bool) {
  if hi - lo <= 16 {
    for i in lo + 1 ... hi + 1 {
      let key = arr[i]
      var j = i - 1
      while j >= lo && lessCand(key, arr[j], rev) {
        arr[j + 1] = arr[j]
        j--
      }
      arr[j + 1] = key
    }
    return
  }
  var i = lo
  var j = hi
  let pivot = arr[lo + ((hi - lo) >> 1)]
  while i <= j {
    while lessCand(arr[i], pivot, rev) { i++ }
    while lessCand(pivot, arr[j], rev) { j-- }
    if i <= j {
      let tmp = arr[i]
      arr[i] = arr[j]
      arr[j] = tmp
      i++
      j--
    }
  }
  if lo < j { sortCands(arr, lo, j, rev) }
  if i < hi { sortCands(arr, i, hi, rev) }
}

private struct SceneSubEncAcc {
  internal var MinX float32
  internal var MinY float32
  internal var MaxX float32
  internal var MaxY float32
  internal var CurveW float64
  internal var CurveH float64
  internal var ActiveH int32
  internal var ActiveV int32
}

internal sealed class PathBandEncoder {
  shared {
    private const RetainedCap int32 = 262144
    private let cacheLock object = Object()
    private let curves List[PathAnalyticCurve] = List[PathAnalyticCurve]()
    private let bounds List[SceneSubCurveBox] = List[SceneSubCurveBox]()
    private let hBands List[PathAnalyticBand] = List[PathAnalyticBand]()
    private let vBands List[PathAnalyticBand] = List[PathAnalyticBand]()
    private let hIdx List[uint32] = List[uint32]()
    private let vIdx List[uint32] = List[uint32]()
    private var slots []SceneSubBandSlot = [0]SceneSubBandSlot
    private var cands []SceneSubBandCand = [0]SceneSubBandCand
    private var acc SceneSubEncAcc
    internal var BuildCount uint64

    internal func EnsureEncoded(path VectorPath, forStroke bool = false) PathBandEncoding? {
      let enc = Encode(path, forStroke)
      return enc.CurveCount > 0 && enc.WordCount > 0 ? enc : nil
    }

    internal func Encode(path VectorPath, forStroke bool = false) PathBandEncoding {
      guard let data = path.payload else { return PathBandEncoding.Empty }
      if let v = Volatile.Read(in data.BandEncoding)
        && v.GeometryRevision == data.GeometryRevision && (!forStroke || v.StrokeCapable) { return v }
      lock (cacheLock) {
        if let v = Volatile.Read(in data.BandEncoding) {
          if v.GeometryRevision == data.GeometryRevision && (!forStroke || v.StrokeCapable) { return v }
          if data.NormalizedOwner != nil {
            return BuildInto(PathGeometry.For(path), v, forStroke || v.StrokeCapable)
          }
        }
        let enc = BuildInto(PathGeometry.For(path), nil, forStroke)
        let built = data.NormalizedOwner != nil && Object.ReferenceEquals(enc, PathBandEncoding.Empty)
          ? PathBandEncoding(data.GeometryRevision) : enc
        Volatile.Write(ref data.BandEncoding, built)
        return built
      }
    }

    internal func Encode(path PathGeometry, forStroke bool = false) PathBandEncoding ->
      BuildInto(path, nil, forStroke)

    private func BuildInto(path PathGeometry, target PathBandEncoding?, forStroke bool) PathBandEncoding {
      try {
        if !BuildScratch(path, forStroke) {
          target?.Reset(path.GeometryRevision)
          return target ?? PathBandEncoding.Empty
        }
        let dst = target ?? PathBandEncoding(path.GeometryRevision)
        dst.Rebuild(acc.MinX, acc.MinY, acc.MaxX, acc.MaxY,
          CollectionsMarshal.AsSpan(hBands), CollectionsMarshal.AsSpan(vBands),
          CollectionsMarshal.AsSpan(hIdx), CollectionsMarshal.AsSpan(vIdx),
          CollectionsMarshal.AsSpan(curves), path.GeometryRevision, forStroke)
        return dst
      } finally {
        Trim(curves)
        Trim(bounds)
        Trim(hBands)
        Trim(vBands)
        Trim(hIdx)
        Trim(vIdx)
        if cands.Length > RetainedCap { cands = [0]SceneSubBandCand }
      }
    }

    private func Trim[T](values List[T]) {
      if values.Capacity <= RetainedCap { return }
      values.Clear()
      values.Capacity = 0
    }

    private func BuildScratch(path PathGeometry, forStroke bool) bool {
      if path == nil || path.QuadraticCount == 0 { return false }
      BuildCount++
      curves.Clear()
      bounds.Clear()
      hBands.Clear()
      vBands.Clear()
      hIdx.Clear()
      vIdx.Clear()
      acc = SceneSubEncAcc{
        MinX: Single.PositiveInfinity, MinY: Single.PositiveInfinity,
        MaxX: Single.NegativeInfinity, MaxY: Single.NegativeInfinity,
      }
      let est = path.QuadraticCount + path.ContourCount
      CollectionsMarshal.SetCount(curves, est)
      CollectionsMarshal.SetCount(bounds, est)
      let cSpan = CollectionsMarshal.AsSpan(curves)
      let bSpan = CollectionsMarshal.AsSpan(bounds)
      var written = 0
      let quads = path.Quadratics
      for ci in 0 ... path.ContourCount {
        let c = path.Contours[ci]
        if c.End <= c.Start { continue }
        let cStart = uint32(written)
        let baseF = ((cStart + uint32(c.End - c.Start) - 1u) << 4) | (c.Closed ? 4u : 0u)
        for qi in c.Start ... c.End {
          let f = baseF | (qi == c.Start ? 1u : 0u) | (qi + 1 == c.End ? 2u : 0u)
          AppendQuad(cSpan, bSpan, ref written, quads[qi], f, cStart, path.LinearOnly)
        }
        if !c.Closed {
          let f = quads[c.Start]
          let l = quads[c.End - 1]
          if l.X1 != f.X0 || l.Y1 != f.Y0 {
            AppendQuad(cSpan, bSpan, ref written, PathQuadratic{
              X0: l.X1, Y0: l.Y1, CX: (l.X1 + f.X0) * 0.5F, CY: (l.Y1 + f.Y0) * 0.5F,
              X1: f.X0, Y1: f.Y0,
            }, PathBandEncoding.CurveFlagSyntheticClose, cStart, true)
          }
        }
      }
      CollectionsMarshal.SetCount(curves, written)
      CollectionsMarshal.SetCount(bounds, written)
      if written == 0 || !Single.IsFinite(acc.MinX) || !Single.IsFinite(acc.MinY)
        || !Single.IsFinite(acc.MaxX) || !Single.IsFinite(acc.MaxY) { return false }
      let hc = ChooseBandCount(forStroke ? written : Math.Max(1, acc.ActiveH), acc.MaxY - acc.MinY, acc.CurveH)
      let vc = ChooseBandCount(forStroke ? written : Math.Max(1, acc.ActiveV), acc.MaxX - acc.MinX, acc.CurveW)
      BuildBands(written, acc.MinY, acc.MaxY, hc, true, acc.MinX, acc.MaxX, hBands, hIdx, forStroke)
      BuildBands(written, acc.MinX, acc.MaxX, vc, false, acc.MinY, acc.MaxY, vBands, vIdx, forStroke)
      return true
    }

    private func ExpandExtremum(p0 float32, c float32, p1 float32, ref lo float32, ref hi float32) {
      let denom = p0 - 2.0F * c + p1
      if MathF.Abs(denom) <= 0.000001F { return }
      let t = (p0 - c) / denom
      if t <= 0.0F || t >= 1.0F { return }
      let inv = 1.0F - t
      let v = inv * inv * p0 + 2.0F * inv * t * c + t * t * p1
      lo = MathF.Min(lo, v)
      hi = MathF.Max(hi, v)
    }

    private func AppendQuad(
      cSpan Span[PathAnalyticCurve], bSpan Span[SceneSubCurveBox],
      ref written int32, q PathQuadratic, flags uint32, cStart uint32, linear bool) {
      if !Single.IsFinite(q.X0) || !Single.IsFinite(q.Y0) || !Single.IsFinite(q.X1) || !Single.IsFinite(q.Y1)
        || (!linear && (!Single.IsFinite(q.CX) || !Single.IsFinite(q.CY))) { return }
      cSpan[written] = PathAnalyticCurve(q.X0, q.Y0, q.CX, q.CY, q.X1, q.Y1, flags, cStart)
      var x0 = MathF.Min(q.X0, q.X1)
      var x1 = MathF.Max(q.X0, q.X1)
      var y0 = MathF.Min(q.Y0, q.Y1)
      var y1 = MathF.Max(q.Y0, q.Y1)
      if !linear {
        ExpandExtremum(q.X0, q.CX, q.X1, ref x0, ref x1)
        ExpandExtremum(q.Y0, q.CY, q.Y1, ref y0, ref y1)
      }
      bSpan[written++] = SceneSubCurveBox(x0, y0, x1, y1)
      if y1 != y0 {
        acc.ActiveH++
        acc.CurveH += float64(y1 - y0)
      }
      if x1 != x0 {
        acc.ActiveV++
        acc.CurveW += float64(x1 - x0)
      }
      acc.MinX = MathF.Min(acc.MinX, x0)
      acc.MinY = MathF.Min(acc.MinY, y0)
      acc.MaxX = MathF.Max(acc.MaxX, x1)
      acc.MaxY = MathF.Max(acc.MaxY, y1)
    }

    private func ChooseBandCount(curveCount int32, extent float32, curveExtent float64) int32 {
      var count = 1
      while count < 32 && count * count < curveCount { count++ }
      if extent <= 0.0F || curveExtent <= 0.0 { return count }
      let useful = Math.Ceiling(float64(extent) * float64(curveCount) / curveExtent)
      let maxUseful = Math.Max(1, int32(Math.Min(2048.0, useful * 2.0)))
      if maxUseful < count { return maxUseful }
      let desired = Math.Min(2048, (curveCount - 1) / 64 + 1)
      return desired <= count ? count : Math.Max(count, int32(Math.Min(float64(desired), useful)))
    }

    private func BuildBands(
      curveCount int32, lo float32, hi float32, count int32, horiz bool,
      rayMin float32, rayMax float32, outBands List[PathAnalyticBand], outIndices List[uint32],
      forStroke bool) {
      if slots.Length < count { slots = [count]SceneSubBandSlot }
      let ext = MathF.Max(0.0F, hi - lo)
      let cf = float32(count)
      for i in 0 ... count {
        slots[i] = SceneSubBandSlot{
          Lo: ext == 0.0F ? lo : lo + ext * float32(i) / cf,
          Hi: ext == 0.0F || i + 1 == count ? hi : lo + ext * float32(i + 1) / cf,
        }
      }
      let bSpan = CollectionsMarshal.AsSpan(bounds)
      if cands.Length < curveCount {
        cands = [ArrayGrowthCapacity(cands.Length, curveCount, 1024)]SceneSubBandCand
      }
      let inv = ext > 0.0F ? float64(count) / float64(ext) : 0.0
      let lo64 = float64(lo)
      let last = count - 1
      var active = 0
      for ci in 0 ... curveCount {
        let b = bSpan[ci]
        let (cMin, cMax) = horiz ? (b.MinY, b.MaxY) : (b.MinX, b.MaxX)
        if (!forStroke && cMin == cMax) || cMax < lo || cMin > hi { continue }
        var b0 = 0
        var b1 = last
        if ext > 0.0F {
          b0 = int32(Math.Clamp((float64(cMin) - lo64) * inv, 0.0, float64(last)))
          b1 = int32(Math.Clamp((float64(cMax) - lo64) * inv, 0.0, float64(last)))
          while b0 > 0 && cMin <= slots[b0 - 1].Hi { b0-- }
          while b1 < last && cMax >= slots[b1 + 1].Lo { b1++ }
          while b0 <= b1 && (cMax < slots[b0].Lo || cMin > slots[b0].Hi) { b0++ }
          while b1 >= b0 && (cMax < slots[b1].Lo || cMin > slots[b1].Hi) { b1-- }
        }
        if b0 > b1 { continue }
        cands[active++] = SceneSubBandCand(
          uint32(ci), horiz ? b.MinX : b.MinY, horiz ? b.MaxX : b.MaxY, b0, b1)
        for k in b0 ... b1 + 1 { slots[k].Count++ }
      }
      let baseIdx = outIndices.Count
      var total = 0
      for i in 0 ... count {
        let fStart = baseIdx + total * 2
        slots[i].FwdStart = fStart
        slots[i].FwdOff = fStart
        slots[i].RevOff = fStart + slots[i].Count
        total += slots[i].Count
      }
      CollectionsMarshal.SetCount(outIndices, baseIdx + total * 2)
      let outIdx = CollectionsMarshal.AsSpan(outIndices)
      for pass in 0 ... 2 {
        let rev = pass == 1
        if active > 1 { sortCands(cands, 0, active - 1, rev) }
        for i in 0 ... active {
          let it = cands[i]
          for b in it.BandStart ... it.BandEnd + 1 {
            if rev { outIdx[slots[b].RevOff++] = it.Index }
            else {
              let fp = slots[b].FwdOff++
              if fp == slots[b].FwdStart {
                slots[b].SplitMin = it.Near
                slots[b].SplitMax = it.Far
              } else { slots[b].SplitMax = MathF.Max(slots[b].SplitMax, it.Far) }
              outIdx[fp] = it.Index
            }
          }
        }
      }
      let flags = horiz ? 1u : 2u
      for i in 0 ... count {
        let s = slots[i]
        let fwd = uint32(s.FwdStart)
        let ulen = uint32(s.Count)
        outBands.Add(PathAnalyticBand(s.Lo, s.Hi,
          s.Count > 0 ? s.SplitMin * 0.5F + s.SplitMax * 0.5F : rayMin * 0.5F + rayMax * 0.5F,
          fwd, ulen, s.Count > 0 ? fwd + ulen : fwd, ulen, flags))
      }
    }
  }
}
