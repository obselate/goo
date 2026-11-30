package Goo

import System
import System.Collections.Generic
import System.Threading

internal data struct PathAnalyticHeader {
  internal let Format uint32
  internal let FillRuleMask uint32
  internal let HorizontalBandCount uint32
  internal let VerticalBandCount uint32
  internal let HorizontalCurveIndexCount uint32
  internal let VerticalCurveIndexCount uint32
  internal let CurveCount uint32
  internal let MetricWordOffset uint32
  internal let MinimumX float32
  internal let MinimumY float32
  internal let MaximumX float32
  internal let MaximumY float32
}

internal data struct PathAnalyticBand {
  internal let Minimum float32
  internal let Maximum float32
  internal let Split float32
  internal let ForwardStart uint32
  internal let ForwardCount uint32
  internal let ReverseStart uint32
  internal let ReverseCount uint32
  internal let Flags uint32
}

internal data struct PathAnalyticCurve {
  internal let X0 float32
  internal let Y0 float32
  internal let CX float32
  internal let CY float32
  internal let X1 float32
  internal let Y1 float32
  internal let Flags uint32
  internal let ContourStart uint32
}

internal sealed class PathBandEncoding {
  internal const FormatVersion uint32 = 1u
  internal const FillRuleNonZeroMask uint32 = 1u
  internal const FillRuleEvenOddMask uint32 = 2u
  internal const HeaderByteStride int64 = 48
  internal const BandByteStride int64 = 32
  internal const IndexByteStride int64 = 4
  internal const CurveByteStride int64 = 32

  shared {
    private var nextEncodingId int64
    internal let Empty PathBandEncoding = CreateEmpty(1uL)

    internal func CreateEmpty(revision uint64) PathBandEncoding {
      let result = PathBandEncoding(0.0F, 0.0F, 0.0F, 0.0F,
        ReadOnlySpan[PathAnalyticBand].Empty, ReadOnlySpan[PathAnalyticBand].Empty,
        ReadOnlySpan[uint32].Empty, ReadOnlySpan[uint32].Empty,
        ReadOnlySpan[PathAnalyticCurve].Empty, 0u, revision)
      result.Reset(revision)
      return result
    }
  }

  private let encodingId uint64
  private var minimumX float32
  private var minimumY float32
  private var maximumX float32
  private var maximumY float32
  private var horizontalBandCount int32
  private var verticalBandCount int32
  private var horizontalIndexCount int32
  private var verticalIndexCount int32
  private var curveCount int32
  private var header PathAnalyticHeader
  private var fillRuleMask uint32
  private var words []uint32
  private var wordCount int32
  private var byteCount int64
  private var geometryRevision uint64
  private var strokeCapable bool

  internal init(minimumX float32, minimumY float32, maximumX float32, maximumY float32,
    horizontalBands ReadOnlySpan[PathAnalyticBand], verticalBands ReadOnlySpan[PathAnalyticBand],
    horizontalCurveIndices ReadOnlySpan[uint32], verticalCurveIndices ReadOnlySpan[uint32],
    curves ReadOnlySpan[PathAnalyticCurve], fillRuleMask uint32, revision uint64 = 1uL,
    strokeCapable bool = false) {
      encodingId = uint64(Interlocked.Increment(ref nextEncodingId))
      words = []uint32{}
      Rebuild(minimumX, minimumY, maximumX, maximumY, horizontalBands,
        verticalBands, horizontalCurveIndices, verticalCurveIndices, curves,
        fillRuleMask, revision, strokeCapable)
    }

  internal prop EncodingId uint64{ get -> encodingId }
  internal prop StrokeCapable bool{ get -> strokeCapable }
  internal prop Format uint32{ get -> FormatVersion }
  internal prop MinimumX float32{ get -> minimumX }
  internal prop MinimumY float32{ get -> minimumY }
  internal prop MaximumX float32{ get -> maximumX }
  internal prop MaximumY float32{ get -> maximumY }
  internal prop Bounds ConservativeBounds {
    get -> ConservativeBounds{ X: minimumX, Y: minimumY, Width: maximumX - minimumX, Height: maximumY - minimumY }
  }
  internal prop Header PathAnalyticHeader{ get -> header }
  internal prop Words []uint32{ get -> words }
  internal prop WordCount int32{ get -> wordCount }
  internal prop FillRuleMask uint32{ get -> fillRuleMask }
  internal prop GeometryRevision uint64{ get -> geometryRevision }
  internal prop HorizontalBandCount int32{ get -> horizontalBandCount }
  internal prop VerticalBandCount int32{ get -> verticalBandCount }
  internal prop HorizontalCurveIndexCount int32{ get -> horizontalIndexCount }
  internal prop VerticalCurveIndexCount int32{ get -> verticalIndexCount }
  internal prop CurveCount int32{ get -> curveCount }
  internal prop ByteCount int64{ get -> byteCount }
  internal prop HeaderByteCount int64{ get -> HeaderByteStride }

  internal func Rebuild(minimumX float32, minimumY float32, maximumX float32, maximumY float32,
    nextHorizontalBands ReadOnlySpan[PathAnalyticBand],
    nextVerticalBands ReadOnlySpan[PathAnalyticBand],
    nextHorizontalIndices ReadOnlySpan[uint32],
    nextVerticalIndices ReadOnlySpan[uint32],
    nextCurves ReadOnlySpan[PathAnalyticCurve], nextFillRuleMask uint32,
    revision uint64, strokeCapable bool = false) {
      this.minimumX = minimumX
      this.minimumY = minimumY
      this.maximumX = maximumX
      this.maximumY = maximumY
      this.strokeCapable = strokeCapable
      horizontalBandCount = nextHorizontalBands.Length
      verticalBandCount = nextVerticalBands.Length
      horizontalIndexCount = nextHorizontalIndices.Length
      verticalIndexCount = nextVerticalIndices.Length
      curveCount = nextCurves.Length
      fillRuleMask = nextFillRuleMask
      geometryRevision = revision == 0uL ? 1uL : revision
      let metricWordOffset = int32(HeaderByteStride / 4)
        + (horizontalBandCount + verticalBandCount) * int32(BandByteStride / 4)
        + (horizontalIndexCount + verticalIndexCount) * int32(IndexByteStride / 4)
        + curveCount * int32(CurveByteStride / 4)
      header = PathAnalyticHeader{
        Format: FormatVersion,
        FillRuleMask: fillRuleMask,
        HorizontalBandCount: uint32(horizontalBandCount),
        VerticalBandCount: uint32(verticalBandCount),
        HorizontalCurveIndexCount: uint32(horizontalIndexCount),
        VerticalCurveIndexCount: uint32(verticalIndexCount),
        CurveCount: uint32(curveCount),
        MetricWordOffset: uint32(metricWordOffset),
        MinimumX: minimumX,
        MinimumY: minimumY,
        MaximumX: maximumX,
        MaximumY: maximumY,
      }
      Repack(nextHorizontalBands, nextVerticalBands, nextHorizontalIndices, nextVerticalIndices, nextCurves)
    }

  internal func Reset(revision uint64) {
    this.minimumX = 0.0F
    this.minimumY = 0.0F
    this.maximumX = 0.0F
    this.maximumY = 0.0F
    horizontalBandCount = 0
    verticalBandCount = 0
    horizontalIndexCount = 0
    verticalIndexCount = 0
    curveCount = 0
    fillRuleMask = 0u
    header = PathAnalyticHeader{}
    geometryRevision = revision == 0uL ? 1uL : revision
    wordCount = 0
    byteCount = 0
  }

  internal func Supports(fillRule FillRule) bool {
    let mask = if fillRule == FillRule.EvenOdd {
      FillRuleEvenOddMask
    } else {
      FillRuleNonZeroMask
    }
    return (fillRuleMask & mask) != 0u
  }

  internal func GetCurve(
    index int32,
    out x0 float32,
    out y0 float32,
    out cx float32,
    out cy float32,
    out x1 float32,
    out y1 float32,
    out flags uint32
  ) {
    let offset = int32(HeaderByteStride / 4L)
      + (horizontalBandCount + verticalBandCount) * int32(BandByteStride / 4L)
      + (horizontalIndexCount + verticalIndexCount) * int32(IndexByteStride / 4L)
      + index * int32(CurveByteStride / 4L)
    x0 = BitConverter.Int32BitsToSingle(int32(words[offset]))
    y0 = BitConverter.Int32BitsToSingle(int32(words[offset + 1]))
    cx = BitConverter.Int32BitsToSingle(int32(words[offset + 2]))
    cy = BitConverter.Int32BitsToSingle(int32(words[offset + 3]))
    x1 = BitConverter.Int32BitsToSingle(int32(words[offset + 4]))
    y1 = BitConverter.Int32BitsToSingle(int32(words[offset + 5]))
    flags = words[offset + 6]
  }

  private func Repack(
    horizontalBands ReadOnlySpan[PathAnalyticBand],
    verticalBands ReadOnlySpan[PathAnalyticBand],
    horizontalCurveIndices ReadOnlySpan[uint32],
    verticalCurveIndices ReadOnlySpan[uint32],
    curves ReadOnlySpan[PathAnalyticCurve]
  ) {
    let metricWords = curveCount == 0 ? 0 : curveCount * 2 + 2
    let requiredWordCount = int32(header.MetricWordOffset) + metricWords
    if requiredWordCount > words.Length {
      words = [ArrayGrowthCapacity(words.Length, requiredWordCount,
        requiredWordCount)]uint32
    }
    wordCount = requiredWordCount
    var offset int32 = 0
    appendHeader(words, ref offset, header)
    appendBands(words, ref offset, horizontalBands)
    appendBands(words, ref offset, verticalBands)
    appendIndices(words, ref offset, horizontalCurveIndices)
    appendIndices(words, ref offset, verticalCurveIndices)
    appendCurves(words, ref offset, curves)
    byteCount = int64(wordCount) * 4
  }

  private func appendHeader(words []uint32, ref offset int32, header PathAnalyticHeader) {
    words[offset] = header.Format
    offset++
    words[offset] = header.FillRuleMask
    offset++
    words[offset] = header.HorizontalBandCount
    offset++
    words[offset] = header.VerticalBandCount
    offset++
    words[offset] = header.HorizontalCurveIndexCount
    offset++
    words[offset] = header.VerticalCurveIndexCount
    offset++
    words[offset] = header.CurveCount
    offset++
    words[offset] = header.MetricWordOffset
    offset++
    words[offset] = BitConverter.SingleToUInt32Bits(header.MinimumX)
    offset++
    words[offset] = BitConverter.SingleToUInt32Bits(header.MinimumY)
    offset++
    words[offset] = BitConverter.SingleToUInt32Bits(header.MaximumX)
    offset++
    words[offset] = BitConverter.SingleToUInt32Bits(header.MaximumY)
    offset++
  }

  private func appendBands(words []uint32, ref offset int32,
    values ReadOnlySpan[PathAnalyticBand]) {
      for i in 0 ... values.Length {
        let value = values[i]
        words[offset] = BitConverter.SingleToUInt32Bits(value.Minimum)
        offset++
        words[offset] = BitConverter.SingleToUInt32Bits(value.Maximum)
        offset++
        words[offset] = BitConverter.SingleToUInt32Bits(value.Split)
        offset++
        words[offset] = value.ForwardStart
        offset++
        words[offset] = value.ForwardCount
        offset++
        words[offset] = value.ReverseStart
        offset++
        words[offset] = value.ReverseCount
        offset++
        words[offset] = value.Flags
        offset++
      }
    }

  private func appendIndices(words []uint32, ref offset int32,
    values ReadOnlySpan[uint32]) {
      if values.Length == 0 { return }
      values.CopyTo(MemoryExtensions.AsSpan(words, offset, values.Length))
      offset += values.Length
    }

  private func appendCurves(words []uint32, ref offset int32,
    values ReadOnlySpan[PathAnalyticCurve]) {
      if values.Length == 0 { return }
      let extent = Math.Max(float64(maximumX) - float64(minimumX), float64(maximumY) - float64(minimumY))
      let normalization = float32(extent > 0.0 ? Math.Min(extent, float64(Single.MaxValue)) : 1.0)
      let metrics = int32(header.MetricWordOffset)
      words[metrics] = BitConverter.SingleToUInt32Bits(normalization)
      var prefix = 0.0
      for i in 0 ... values.Length {
        let value = values[i]
        words[offset] = BitConverter.SingleToUInt32Bits(value.X0)
        offset++
        words[offset] = BitConverter.SingleToUInt32Bits(value.Y0)
        offset++
        words[offset] = BitConverter.SingleToUInt32Bits(value.CX)
        offset++
        words[offset] = BitConverter.SingleToUInt32Bits(value.CY)
        offset++
        words[offset] = BitConverter.SingleToUInt32Bits(value.X1)
        offset++
        words[offset] = BitConverter.SingleToUInt32Bits(value.Y1)
        offset++
        words[offset] = value.Flags
        offset++
        words[offset] = value.ContourStart
        offset++
        let length = (value.Flags & 8u) != 0u
          ? 0.0
          : PathCurves.QuadraticArcLength(
            float64(value.X0), float64(value.Y0),
            float64(value.CX), float64(value.CY),
            float64(value.X1), float64(value.Y1)) / float64(normalization)
        words[metrics + 1 + i * 2] = BitConverter.SingleToUInt32Bits(float32(prefix))
        words[metrics + 2 + i * 2] = BitConverter.SingleToUInt32Bits(float32(length))
        prefix += length
      }
      words[metrics + 1 + values.Length * 2] = BitConverter.SingleToUInt32Bits(float32(prefix))
    }
}
