package Goo

import System
import System.Collections.Generic
import System.Runtime.InteropServices
import System.Threading

internal sealed class PathBandEncoder {
  shared {
    private const BaseBandCount int32 = 32
    private const MaxBandCount int32 = 2048
    private const RetainedCapacity int32 = 262144
    private const NonZeroFillRuleMask uint32 = 1u
    private const EvenOddFillRuleMask uint32 = 2u
    private let cacheLock object = Object()
    private let curveScratch List[PathAnalyticCurve] = List[PathAnalyticCurve]()
    private let boundsScratch List[PathCurveBounds] = List[PathCurveBounds]()
    private let horizontalBandScratch List[PathAnalyticBand] = List[PathAnalyticBand]()
    private let verticalBandScratch List[PathAnalyticBand] = List[PathAnalyticBand]()
    private let horizontalIndexScratch List[uint32] = List[uint32]()
    private let verticalIndexScratch List[uint32] = List[uint32]()
    private var bandLows []float32 = [0]float32
    private var bandHighs []float32 = [0]float32
    private var bandCounts []int32 = [0]int32
    private var bandFwdStarts []int32 = [0]int32
    private var bandFwdOffsets []int32 = [0]int32
    private var bandRevOffsets []int32 = [0]int32
    private var bandSplitMins []float32 = [0]float32
    private var bandSplitMaxs []float32 = [0]float32
    private var activeCandidates []PathBandCandidate = [0]PathBandCandidate
    private var scratchMinimumX float32
    private var scratchMinimumY float32
    private var scratchMaximumX float32
    private var scratchMaximumY float32
    internal var BuildCount uint64
    private var scratchCurveWidth float64
    private var scratchCurveHeight float64
    private var scratchActiveHorizontal int32
    private var scratchActiveVertical int32
    private var scratchAllAxisAligned bool

    internal func EnsureEncoded(path VectorPath, forStroke bool = false) PathBandEncoding? {
      let encoding = Encode(path, forStroke)
      return encoding.CurveCount > 0 && encoding.WordCount > 0 ? encoding : nil
    }

    internal func Encode(path VectorPath, forStroke bool = false) PathBandEncoding {
      guard let data = path.payload else { return PathBandEncoding.Empty }
      let cached = Volatile.Read(in data.BandEncoding)
      if let value = cached {
        if value.GeometryRevision == data.GeometryRevision && (!forStroke || value.StrokeCapable) { return value }
      }
      lock (cacheLock) {
        let retained = Volatile.Read(in data.BandEncoding)
        if let value = retained {
          if value.GeometryRevision == data.GeometryRevision && (!forStroke || value.StrokeCapable) { return value }
          if data.NormalizedOwner != nil {
            let geometry = PathGeometry.For(path)
            if EncodeInto(geometry, value, forStroke || value.StrokeCapable) {
              return value
            }
            value.Reset(data.GeometryRevision)
            return value
          }
        }
        let encoded = Encode(PathGeometry.For(path), forStroke)
        let built = if data.NormalizedOwner != nil
          && Object.ReferenceEquals(encoded, PathBandEncoding.Empty) {
            PathBandEncoding.CreateEmpty(data.GeometryRevision)
          } else {
            encoded
          }
        Volatile.Write(ref data.BandEncoding, built)
        return built
      }
    }

    internal func Encode(path PathGeometry, forStroke bool = false) PathBandEncoding {
      try {
        if !BuildScratch(path, forStroke) { return PathBandEncoding.Empty }
        return PathBandEncoding(
          scratchMinimumX, scratchMinimumY, scratchMaximumX, scratchMaximumY,
          CollectionsMarshal.AsSpan(horizontalBandScratch),
          CollectionsMarshal.AsSpan(verticalBandScratch),
          CollectionsMarshal.AsSpan(horizontalIndexScratch),
          CollectionsMarshal.AsSpan(verticalIndexScratch),
          CollectionsMarshal.AsSpan(curveScratch), NonZeroFillRuleMask | EvenOddFillRuleMask,
          path.GeometryRevision, forStroke)
      } finally {
        ReleaseScratch()
      }
    }

    private func EncodeInto(path PathGeometry, target PathBandEncoding, forStroke bool) bool {
      try {
        if !BuildScratch(path, forStroke) { return false }
        target.Rebuild(scratchMinimumX, scratchMinimumY, scratchMaximumX, scratchMaximumY,
          CollectionsMarshal.AsSpan(horizontalBandScratch),
          CollectionsMarshal.AsSpan(verticalBandScratch),
          CollectionsMarshal.AsSpan(horizontalIndexScratch),
          CollectionsMarshal.AsSpan(verticalIndexScratch),
          CollectionsMarshal.AsSpan(curveScratch), NonZeroFillRuleMask | EvenOddFillRuleMask,
          path.GeometryRevision, forStroke)
        return true
      } finally {
        ReleaseScratch()
      }
    }

    private func ReleaseScratch() {
      ReleaseScratch(curveScratch)
      ReleaseScratch(boundsScratch)
      ReleaseScratch(horizontalBandScratch)
      ReleaseScratch(verticalBandScratch)
      ReleaseScratch(horizontalIndexScratch)
      ReleaseScratch(verticalIndexScratch)
      if activeCandidates.Length > RetainedCapacity {
        activeCandidates = [0]PathBandCandidate
      }
    }

    private func ReleaseScratch[T](values List[T]) {
      if values.Capacity > RetainedCapacity {
        values.Clear()
        values.Capacity = 0
      }
    }

    private func BuildScratch(path PathGeometry, forStroke bool) bool {
      if path == nil || path.QuadraticCount == 0 { return false }
      BuildCount++
      curveScratch.Clear()
      boundsScratch.Clear()
      horizontalBandScratch.Clear()
      verticalBandScratch.Clear()
      horizontalIndexScratch.Clear()
      verticalIndexScratch.Clear()
      scratchMinimumX = Single.PositiveInfinity
      scratchMinimumY = Single.PositiveInfinity
      scratchMaximumX = Single.NegativeInfinity
      scratchMaximumY = Single.NegativeInfinity
      scratchCurveWidth = 0.0
      scratchCurveHeight = 0.0
      scratchActiveHorizontal = 0
      scratchActiveVertical = 0
      scratchAllAxisAligned = true
      let linearOnly = path.LinearOnly
      let estimatedCurves = path.QuadraticCount + path.ContourCount
      CollectionsMarshal.SetCount(curveScratch, estimatedCurves)
      CollectionsMarshal.SetCount(boundsScratch, estimatedCurves)
      let curveSpan = CollectionsMarshal.AsSpan(curveScratch)
      let boundsSpan = CollectionsMarshal.AsSpan(boundsScratch)
      var written int32 = 0
      var minX = Single.PositiveInfinity
      var minY = Single.PositiveInfinity
      var maxX = Single.NegativeInfinity
      var maxY = Single.NegativeInfinity
      var curveWidth = 0.0
      var curveHeight = 0.0
      var activeHorizontal int32 = 0
      var activeVertical int32 = 0
      var allAxisAligned = true
      let quadratics = path.Quadratics
      let contours = path.Contours
      if linearOnly {
        for contourIndex in 0 ... path.ContourCount {
          let contour = contours[contourIndex]
          if contour.End <= contour.Start { continue }
          let contourStart = uint32(written)
          let contourEnd = contourStart + uint32(contour.End - contour.Start) - 1u
          let baseFlags = (contourEnd << PathBandEncoding.CurveContourEndShift) | (contour.Closed ? PathBandEncoding.CurveFlagContourClosed : 0u)
          for quadraticIndex in contour.Start ... contour.End {
            let q = quadratics[quadraticIndex]
            let x0 = q.X0
            let y0 = q.Y0
            let x1 = q.X1
            let y1 = q.Y1
            if !finite(x0) || !finite(y0) || !finite(x1) || !finite(y1) { continue }
            var flags = baseFlags
            if quadraticIndex == contour.Start { flags |= PathBandEncoding.CurveFlagContourStart }
            if quadraticIndex + 1 == contour.End { flags |= PathBandEncoding.CurveFlagContourEnd }
            curveSpan[written] = PathAnalyticCurve{
              X0: x0, Y0: y0, CX: q.CX, CY: q.CY, X1: x1, Y1: y1,
              Flags: flags, ContourStart: contourStart,
            }
            let cMinX = x0 < x1 ? x0 : x1
            let cMaxX = x0 > x1 ? x0 : x1
            let cMinY = y0 < y1 ? y0 : y1
            let cMaxY = y0 > y1 ? y0 : y1
            boundsSpan[written] = PathCurveBounds{
              MinimumX: cMinX, MinimumY: cMinY, MaximumX: cMaxX, MaximumY: cMaxY,
            }
            written++
            let dx = cMaxX - cMinX
            let dy = cMaxY - cMinY
            if dy != 0.0F {
              activeHorizontal++
              curveHeight += float64(dy)
            }
            if dx != 0.0F {
              activeVertical++
              curveWidth += float64(dx)
            }
            if dx != 0.0F && dy != 0.0F { allAxisAligned = false }
            if cMinX < minX { minX = cMinX }
            if cMinY < minY { minY = cMinY }
            if cMaxX > maxX { maxX = cMaxX }
            if cMaxY > maxY { maxY = cMaxY }
          }
          if !contour.Closed {
            let first = quadratics[contour.Start]
            let last = quadratics[contour.End - 1]
            let x0 = last.X1
            let y0 = last.Y1
            let x1 = first.X0
            let y1 = first.Y0
            if (x0 != x1 || y0 != y1) && finite(x0) && finite(y0) && finite(x1) && finite(y1) {
              curveSpan[written] = PathAnalyticCurve{
                X0: x0, Y0: y0, CX: (x0 + x1) * 0.5F, CY: (y0 + y1) * 0.5F, X1: x1, Y1: y1,
                Flags: PathBandEncoding.CurveFlagSyntheticClose, ContourStart: contourStart,
              }
              let cMinX = x0 < x1 ? x0 : x1
              let cMaxX = x0 > x1 ? x0 : x1
              let cMinY = y0 < y1 ? y0 : y1
              let cMaxY = y0 > y1 ? y0 : y1
              boundsSpan[written] = PathCurveBounds{
                MinimumX: cMinX, MinimumY: cMinY, MaximumX: cMaxX, MaximumY: cMaxY,
              }
              written++
              let dx = cMaxX - cMinX
              let dy = cMaxY - cMinY
              if dy != 0.0F {
                activeHorizontal++
                curveHeight += float64(dy)
              }
              if dx != 0.0F {
                activeVertical++
                curveWidth += float64(dx)
              }
              if dx != 0.0F && dy != 0.0F { allAxisAligned = false }
              if cMinX < minX { minX = cMinX }
              if cMinY < minY { minY = cMinY }
              if cMaxX > maxX { maxX = cMaxX }
              if cMaxY > maxY { maxY = cMaxY }
            }
          }
        }
        scratchMinimumX = minX
        scratchMinimumY = minY
        scratchMaximumX = maxX
        scratchMaximumY = maxY
        scratchCurveWidth = curveWidth
        scratchCurveHeight = curveHeight
        scratchActiveHorizontal = activeHorizontal
        scratchActiveVertical = activeVertical
        scratchAllAxisAligned = allAxisAligned
      } else {
        for contourIndex in 0 ... path.ContourCount {
          let contour = contours[contourIndex]
          if contour.End <= contour.Start { continue }
          let contourStart = uint32(written)
          let contourEnd = contourStart + uint32(contour.End - contour.Start) - 1u
          for quadraticIndex in contour.Start ... contour.End {
            var flags = (contourEnd << PathBandEncoding.CurveContourEndShift) | (contour.Closed ? PathBandEncoding.CurveFlagContourClosed : 0u)
            if quadraticIndex == contour.Start { flags |= PathBandEncoding.CurveFlagContourStart }
            if quadraticIndex + 1 == contour.End { flags |= PathBandEncoding.CurveFlagContourEnd }
            appendScratchQuadratic(curveSpan, boundsSpan, ref written, quadratics[quadraticIndex], flags, contourStart, false)
          }
          if !contour.Closed {
            let first = quadratics[contour.Start]
            let last = quadratics[contour.End - 1]
            if last.X1 != first.X0 || last.Y1 != first.Y0 {
              appendScratchQuadratic(curveSpan, boundsSpan, ref written, PathQuadratic{
                X0: last.X1,
                Y0: last.Y1,
                CX: (last.X1 + first.X0) * 0.5F,
                CY: (last.Y1 + first.Y0) * 0.5F,
                X1: first.X0,
                Y1: first.Y0,
              }, PathBandEncoding.CurveFlagSyntheticClose, contourStart, true)
            }
          }
        }
      }
      CollectionsMarshal.SetCount(curveScratch, written)
      CollectionsMarshal.SetCount(boundsScratch, written)
      if curveScratch.Count == 0 || !finite(scratchMinimumX) || !finite(scratchMinimumY)
        || !finite(scratchMaximumX) || !finite(scratchMaximumY) { return false }
      if scratchMaximumX < scratchMinimumX {
        let swap = scratchMinimumX
        scratchMinimumX = scratchMaximumX
        scratchMaximumX = swap
      }
      if scratchMaximumY < scratchMinimumY {
        let swap = scratchMinimumY
        scratchMinimumY = scratchMaximumY
        scratchMaximumY = swap
      }
      let hEffectiveCount = if forStroke { curveScratch.Count } else { Math.Max(1, scratchActiveHorizontal) }
      let vEffectiveCount = if forStroke { curveScratch.Count } else { Math.Max(1, scratchActiveVertical) }
      let horizontalCount = chooseBandCount(hEffectiveCount,
        scratchMaximumY - scratchMinimumY, scratchCurveHeight)
      let verticalCount = chooseBandCount(vEffectiveCount,
        scratchMaximumX - scratchMinimumX, scratchCurveWidth)
      let pointIntervals = !forStroke && scratchAllAxisAligned
      buildBands(curveScratch, scratchMinimumY, scratchMaximumY, horizontalCount, true,
        scratchMinimumX, scratchMaximumX, horizontalBandScratch, horizontalIndexScratch,
        forStroke, pointIntervals)
      buildBands(curveScratch, scratchMinimumX, scratchMaximumX, verticalCount, false,
        scratchMinimumY, scratchMaximumY, verticalBandScratch, verticalIndexScratch,
        forStroke, pointIntervals)
      return true
    }

    private func appendScratchQuadratic(curveSpan Span[PathAnalyticCurve], boundsSpan Span[PathCurveBounds],
      ref written int32, quadratic PathQuadratic, flags uint32, contourStart uint32, linear bool) {
      if !finiteQuadratic(quadratic) { return }
      let x0 = quadratic.X0
      let y0 = quadratic.Y0
      let cx = quadratic.CX
      let cy = quadratic.CY
      let x1 = quadratic.X1
      let y1 = quadratic.Y1
      curveSpan[written] = PathAnalyticCurve{
        X0: x0,
        Y0: y0,
        CX: cx,
        CY: cy,
        X1: x1,
        Y1: y1,
        Flags: flags,
        ContourStart: contourStart,
      }
      var minX = x0 < x1 ? x0 : x1
      var maxX = x0 > x1 ? x0 : x1
      var minY = y0 < y1 ? y0 : y1
      var maxY = y0 > y1 ? y0 : y1
      if !linear {
        let denomX = x0 - 2.0F * cx + x1
        if MathF.Abs(denomX) > 0.000001F {
          let tx = (x0 - cx) / denomX
          if tx > 0.0F && tx < 1.0F {
            let inv = 1.0F - tx
            let vx = inv * inv * x0 + 2.0F * inv * tx * cx + tx * tx * x1
            if vx < minX { minX = vx }
            if vx > maxX { maxX = vx }
          }
        }
        let denomY = y0 - 2.0F * cy + y1
        if MathF.Abs(denomY) > 0.000001F {
          let ty = (y0 - cy) / denomY
          if ty > 0.0F && ty < 1.0F {
            let inv = 1.0F - ty
            let vy = inv * inv * y0 + 2.0F * inv * ty * cy + ty * ty * y1
            if vy < minY { minY = vy }
            if vy > maxY { maxY = vy }
          }
        }
      }
      boundsSpan[written] = PathCurveBounds{
        MinimumX: minX,
        MinimumY: minY,
        MaximumX: maxX,
        MaximumY: maxY,
      }
      written++
      let dx = maxX - minX
      let dy = maxY - minY
      if dy != 0.0F {
        scratchActiveHorizontal++
        scratchCurveHeight += float64(dy)
      }
      if dx != 0.0F {
        scratchActiveVertical++
        scratchCurveWidth += float64(dx)
      }
      if dx != 0.0F && dy != 0.0F { scratchAllAxisAligned = false }
      if minX < scratchMinimumX { scratchMinimumX = minX }
      if minY < scratchMinimumY { scratchMinimumY = minY }
      if maxX > scratchMaximumX { scratchMaximumX = maxX }
      if maxY > scratchMaximumY { scratchMaximumY = maxY }
    }

    private func chooseBandCount(curveCount int32, extent float32, curveExtent float64) int32 {
      var count int32 = 1
      while count < BaseBandCount && count * count < curveCount {
        count++
      }
      if extent <= 0.0F || curveExtent <= 0.0 { return count }
      let useful = Math.Ceiling(float64(extent) * float64(curveCount) / curveExtent)
      let maxUseful = Math.Max(1, int32(Math.Min(float64(MaxBandCount), useful * 2.0)))
      if maxUseful < count { return maxUseful }
      let desired = Math.Min(MaxBandCount, (curveCount - 1) / 64 + 1)
      if desired <= count { return count }
      return Math.Max(count, int32(Math.Min(float64(desired), useful)))
    }

    private func buildBands(curves List[PathAnalyticCurve], minimum float32, maximum float32,
      count int32, horizontal bool, rayMinimum float32, rayMaximum float32,
      bands List[PathAnalyticBand], indices List[uint32],
      forStroke bool, pointIntervals bool) {
        if bandLows.Length < count {
          bandLows = [count]float32
          bandHighs = [count]float32
          bandCounts = [count]int32
          bandFwdStarts = [count]int32
          bandFwdOffsets = [count]int32
          bandRevOffsets = [count]int32
          bandSplitMins = [count]float32
          bandSplitMaxs = [count]float32
        }
        var extent = maximum - minimum
        if extent < 0.0F { extent = 0.0F }
        let countFloat = float32(count)
        for bandIndex in 0 ... count {
          bandLows[bandIndex] = if extent == 0.0F {
            minimum
          } else {
            minimum + extent * float32(bandIndex) / countFloat
          }
          bandHighs[bandIndex] = if extent == 0.0F || bandIndex + 1 == count {
            maximum
          } else {
            minimum + extent * float32(bandIndex + 1) / countFloat
          }
          bandCounts[bandIndex] = 0
        }

        let boundsSpan = CollectionsMarshal.AsSpan(boundsScratch)
        let curveCount = curves.Count
        if activeCandidates.Length < curveCount {
          activeCandidates = [ArrayGrowthCapacity(activeCandidates.Length, curveCount, 1024)]PathBandCandidate
        }
        let invBand = extent > 0.0F ? float64(count) / float64(extent) : 0.0
        let min64 = float64(minimum)
        let lastBand = count - 1
        var activeCount int32 = 0
        for curveIndex in 0 ... curveCount {
          let bounds = boundsSpan[curveIndex]
          let curveMinimum = if horizontal { bounds.MinimumY } else { bounds.MinimumX }
          let curveMaximum = if horizontal { bounds.MaximumY } else { bounds.MaximumX }
          if (!forStroke && curveMinimum == curveMaximum)
            || curveMaximum < minimum || curveMinimum > maximum {
            continue
          }
          var b0 int32 = 0
          var b1 int32 = lastBand
          if extent > 0.0F {
            let scaledLow = (float64(curveMinimum) - min64) * invBand
            if scaledLow > 0.0 {
              b0 = scaledLow >= float64(lastBand) ? lastBand : int32(scaledLow)
            }
            let scaledHigh = (float64(curveMaximum) - min64) * invBand
            if scaledHigh < float64(lastBand) {
              b1 = scaledHigh <= 0.0 ? 0 : int32(scaledHigh)
            }
            while b0 > 0 && curveMinimum <= bandHighs[b0 - 1] { b0-- }
            while b1 < lastBand && curveMaximum >= bandLows[b1 + 1] { b1++ }
            while b0 <= b1 && !(curveMaximum >= bandLows[b0] && curveMinimum <= bandHighs[b0]) { b0++ }
            while b1 >= b0 && !(curveMaximum >= bandLows[b1] && curveMinimum <= bandHighs[b1]) { b1-- }
          }
          if b0 > b1 { continue }
          activeCandidates[activeCount] = PathBandCandidate{
            Index: uint32(curveIndex),
            Near: if horizontal { bounds.MinimumX } else { bounds.MinimumY },
            Far: if horizontal { bounds.MaximumX } else { bounds.MaximumY },
            BandStart: b0,
            BandEnd: b1,
          }
          activeCount++
          var b = b0
          while b <= b1 {
            bandCounts[b]++
            b++
          }
        }

        let baseIndexCount = indices.Count
        var totalEntries int32 = 0
        for bandIndex in 0 ... count {
          let len = bandCounts[bandIndex]
          let fwdStart = baseIndexCount + totalEntries * 2
          bandFwdStarts[bandIndex] = fwdStart
          bandFwdOffsets[bandIndex] = fwdStart
          bandRevOffsets[bandIndex] = if pointIntervals { fwdStart + len * 2 - 1 } else { fwdStart + len }
          totalEntries += len
        }

        CollectionsMarshal.SetCount(indices, baseIndexCount + totalEntries * 2)
        let outIndices = CollectionsMarshal.AsSpan(indices)
        let activeSpan = MemoryExtensions.AsSpan(activeCandidates, 0, activeCount)
        if activeCount > 1 {
          sortForwardAdaptive(activeSpan)
        }
        if pointIntervals {
          for i in 0 ... activeCount {
            let item = activeSpan[i]
            let idx = item.Index
            let coord = item.Near
            var b = item.BandStart
            let bEnd = item.BandEnd
            while b <= bEnd {
              let fwdPos = bandFwdOffsets[b]
              if fwdPos == bandFwdStarts[b] { bandSplitMins[b] = coord }
              bandSplitMaxs[b] = coord
              outIndices[fwdPos] = idx
              bandFwdOffsets[b] = fwdPos + 1
              let revPos = bandRevOffsets[b]
              outIndices[revPos] = idx
              bandRevOffsets[b] = revPos - 1
              b++
            }
          }
        } else {
          for i in 0 ... activeCount {
            let item = activeSpan[i]
            let idx = item.Index
            let near = item.Near
            let far = item.Far
            var b = item.BandStart
            let bEnd = item.BandEnd
            while b <= bEnd {
              let fwdPos = bandFwdOffsets[b]
              if fwdPos == bandFwdStarts[b] {
                bandSplitMins[b] = near
                bandSplitMaxs[b] = far
              } else if far > bandSplitMaxs[b] {
                bandSplitMaxs[b] = far
              }
              outIndices[fwdPos] = idx
              bandFwdOffsets[b] = fwdPos + 1
              b++
            }
          }
          if activeCount > 1 {
            sortReverseAdaptive(activeSpan)
          }
          for i in 0 ... activeCount {
            let item = activeSpan[i]
            let idx = item.Index
            var b = item.BandStart
            let bEnd = item.BandEnd
            while b <= bEnd {
              let revPos = bandRevOffsets[b]
              outIndices[revPos] = idx
              bandRevOffsets[b] = revPos + 1
              b++
            }
          }
        }

        let bandFlags = if horizontal { 1u } else { 2u }
        for bandIndex in 0 ... count {
          let len = bandCounts[bandIndex]
          let fwdStart = uint32(bandFwdStarts[bandIndex])
          if len > 0 {
            bands.Add(PathAnalyticBand{
              Minimum: bandLows[bandIndex],
              Maximum: bandHighs[bandIndex],
              Split: midpoint(bandSplitMins[bandIndex], bandSplitMaxs[bandIndex]),
              ForwardStart: fwdStart,
              ForwardCount: uint32(len),
              ReverseStart: fwdStart + uint32(len),
              ReverseCount: uint32(len),
              Flags: bandFlags,
            })
          } else {
            bands.Add(PathAnalyticBand{
              Minimum: bandLows[bandIndex],
              Maximum: bandHighs[bandIndex],
              Split: midpoint(rayMinimum, rayMaximum),
              ForwardStart: fwdStart,
              ForwardCount: 0u,
              ReverseStart: fwdStart,
              ReverseCount: 0u,
              Flags: bandFlags,
            })
          }
        }
      }

    private func sortForwardAdaptive(values Span[PathBandCandidate]) {
      let budget = values.Length * 2
      var shifts int32 = 0
      for i in 1 ... values.Length {
        let key = values[i]
        var j = i - 1
        while j >= 0 {
          let prev = values[j]
          let less = key.Near < prev.Near
            || (key.Near == prev.Near && (key.Far > prev.Far || (key.Far == prev.Far && key.Index < prev.Index)))
          if !less { break }
          values[j + 1] = prev
          j--
          shifts++
          if shifts > budget {
            values[j + 1] = key
            let depthLimit = 2 * (31 - System.Numerics.BitOperations.LeadingZeroCount(uint32(values.Length)))
            introSort(values, false, depthLimit)
            return
          }
        }
        values[j + 1] = key
      }
    }

    private func sortReverseAdaptive(values Span[PathBandCandidate]) {
      let budget = values.Length * 2
      var shifts int32 = 0
      for i in 1 ... values.Length {
        let key = values[i]
        var j = i - 1
        while j >= 0 {
          let prev = values[j]
          let less = key.Far > prev.Far
            || (key.Far == prev.Far && (key.Near < prev.Near || (key.Near == prev.Near && key.Index < prev.Index)))
          if !less { break }
          values[j + 1] = prev
          j--
          shifts++
          if shifts > budget {
            values[j + 1] = key
            let depthLimit = 2 * (31 - System.Numerics.BitOperations.LeadingZeroCount(uint32(values.Length)))
            introSort(values, true, depthLimit)
            return
          }
        }
        values[j + 1] = key
      }
    }

    private func introSort(values Span[PathBandCandidate], reverse bool, depthLimit int32) {
      var lo int32 = 0
      var hi = values.Length - 1
      var depth = depthLimit
      while hi - lo >= 16 {
        if depth == 0 {
          heapSort(values.Slice(lo, hi - lo + 1), reverse)
          return
        }
        depth--
        let mid = lo + ((hi - lo) >> 1)
        if precedes(in values[mid], in values[lo], reverse) {
          let t = values[lo]
          values[lo] = values[mid]
          values[mid] = t
        }
        if precedes(in values[hi], in values[lo], reverse) {
          let t = values[lo]
          values[lo] = values[hi]
          values[hi] = t
        }
        if precedes(in values[hi], in values[mid], reverse) {
          let t = values[mid]
          values[mid] = values[hi]
          values[hi] = t
        }
        let pivot = values[mid]
        var i = lo
        var j = hi
        while true {
          while precedes(in values[i], in pivot, reverse) { i++ }
          while precedes(in pivot, in values[j], reverse) { j-- }
          if i >= j { break }
          let t = values[i]
          values[i] = values[j]
          values[j] = t
          i++
          j--
        }
        if j - lo < hi - j {
          if j > lo { introSort(values.Slice(lo, j - lo + 1), reverse, depth) }
          lo = j + 1
        } else {
          if hi > j + 1 { introSort(values.Slice(j + 1, hi - j), reverse, depth) }
          hi = j
        }
      }
      for i in lo + 1 ... hi + 1 {
        let key = values[i]
        var j = i - 1
        while j >= lo && precedes(in key, in values[j], reverse) {
          values[j + 1] = values[j]
          j--
        }
        values[j + 1] = key
      }
    }

    private func heapSort(values Span[PathBandCandidate], reverse bool) {
      var root = values.Length / 2
      var end = values.Length
      while end > 1 {
        if root > 0 {
          root--
        } else {
          end--
          let swap = values[end]
          values[end] = values[0]
          values[0] = swap
        }
        let value = values[root]
        var parent = root
        var child = parent * 2 + 1
        while child < end {
          if child + 1 < end && precedes(in values[child], in values[child + 1], reverse) {
            child++
          }
          if !precedes(in value, in values[child], reverse) { break }
          values[parent] = values[child]
          parent = child
          child = parent * 2 + 1
        }
        values[parent] = value
      }
    }

    private func precedes(in left PathBandCandidate, in right PathBandCandidate, reverse bool) bool ->
      if reverse { precedesReverse(in left, in right) } else { precedesForward(in left, in right) }

    private func precedesForward(in left PathBandCandidate, in right PathBandCandidate) bool {
      if left.Near < right.Near { return true }
      if left.Near > right.Near { return false }
      if left.Far > right.Far { return true }
      return if left.Far < right.Far { false } else { left.Index < right.Index }
    }

    private func precedesReverse(in left PathBandCandidate, in right PathBandCandidate) bool {
      if left.Far > right.Far { return true }
      if left.Far < right.Far { return false }
      if left.Near < right.Near { return true }
      return if left.Near > right.Near { false } else { left.Index < right.Index }
    }

    private func finiteQuadratic(value PathQuadratic) bool -> finite(value.X0) && finite(value.Y0) && finite(value.CX) && finite(value.CY)
      && finite(value.X1) && finite(value.Y1)

    private func midpoint(low float32, high float32) float32 -> low * 0.5F + high * 0.5F

    private func finite(value float32) bool -> !Single.IsNaN(value) && !Single.IsInfinity(value)
  }
}

internal data struct PathBandCandidate {
  internal var Index uint32
  internal var Near float32
  internal var Far float32
  internal var BandStart int32
  internal var BandEnd int32
}

internal data struct PathCurveBounds {
  internal let MinimumX float32
  internal let MinimumY float32
  internal let MaximumX float32
  internal let MaximumY float32
}
