package Goo

import System
import System.Collections.Generic
import System.Text

internal data struct ParagraphPaintSpan(Start int32, End int32, Style TextResolvedStyle) { }

internal data struct ParagraphShapeGroup(Start int32, End int32, Style TextResolvedStyle,
  EffectiveDirection int32) { }

internal data struct ParagraphWrappedLine(Start int32, End int32) { }

internal struct ParagraphCluster {
  internal var End int32
  internal var Advance float32
  internal var Spacing float32
  internal var Flags uint8
}

internal sealed class ParagraphShapedRun : IDisposable {
  internal var LogicalStart int32
  internal var LogicalEnd int32
  internal var Script uint32
  internal var RightToLeft bool
  internal var Family string
  internal var LetterSpacing float32
  internal var Width float32
  internal var Ascent float32
  internal var Descent float32
  internal var Glyphs []uint32
  internal var Clusters []uint32
  internal var Points []TextPoint
  internal var PenX []float32
  internal var PenEndX []?float32
  internal var Lease TypefaceLease
  private var disposed bool

  public func Dispose() {
    if disposed { return }
    disposed = true
    Lease.Dispose()
  }
}

internal sealed class ShapedParagraph : IDisposable {
  internal const ClusterBoundaryBit uint8 = uint8(1)
  internal const UnsafeBreakBit uint8 = uint8(2)
  internal const CanBreakBit uint8 = uint8(4)
  internal const GraphemeStartBit uint8 = uint8(8)
  private const ClusterHasGlyphBit uint8 = uint8(1)
  private const ClusterUnsafeBit uint8 = uint8(2)
  private const ClusterScratchRetainedCapacity int32 = 4096
  private const WrapWidthEpsilon float32 = 0.0001F
  private const ScriptArabic uint32 = 0x41726162u
  private const ScriptSyriac uint32 = 0x53797263u
  private const ScriptNko uint32 = 0x4E6B6F6Fu
  private const ScriptMandaic uint32 = 0x4D616E64u
  private const ScriptMongolian uint32 = 0x4D6F6E67u
  private const ScriptPhagsPa uint32 = 0x50686167u
  private const ScriptAdlam uint32 = 0x41646C6Du
  private const ScriptHanifiRohingya uint32 = 0x526F6867u

  internal prop Paragraph TextParagraphAnalysis{ get; init; }
  internal prop Text string{ get -> Paragraph.Text }
  internal prop RightToLeft bool{ get; init; }
  internal prop HasBidiInfo bool{ get; init; }
  internal prop BaseAscent float32{ get; init; }
  internal prop BaseDescent float32{ get; init; }
  internal prop TotalWidth float32{ get; init; }
  internal prop Groups []ParagraphShapeGroup{ get; init; }
  internal prop PaintSpans []ParagraphPaintSpan{ get; init; }
  internal prop Runs List[ParagraphShapedRun]{ get; init; }
  internal prop PrefixWidth []float32{ get; init; }
  internal prop LeadingSpacing []?float32{ get; init; }
  internal prop BoundaryFlags []uint8{ get; init; }
  private var disposed bool

  internal func MeasureSlice(start int32, end int32) float32 {
    if end <= start { return 0.0F }
    var w = PrefixWidth[end] - PrefixWidth[start]
    if let leading = LeadingSpacing { w = w - leading[start] }
    return w < 0.0F ? 0.0F : w
  }

  internal func ComputeMinContentWidth() float32 {
    let len = Text.Length
    if len == 0 { return 0.0F }
    var maxWord = 0.0F
    var wordStart int32 = 0
    var gPrev int32 = 0
    var idx int32 = 1
    while idx <= len {
      let atEnd = idx == len
      if atEnd || (BoundaryFlags[idx] & GraphemeStartBit) != uint8(0) {
        if (BoundaryFlags[idx] & CanBreakBit) != uint8(0) || atEnd {
          let ch = Text[idx - 1]
          let end = (ch == ' ' || ch == '\t') ? gPrev : idx
          if end > wordStart {
            let w = MeasureSlice(wordStart, end)
            if w > maxWord { maxWord = w }
          }
          wordStart = idx
        }
        gPrev = idx
      }
      idx++
    }
    return maxWord
  }

  internal func NextGraphemeEnd(start int32) int32 {
    let len = Text.Length
    if start >= len { return len }
    var next = start + 1
    while next < len && (BoundaryFlags[next] & GraphemeStartBit) == uint8(0) { next++ }
    return next
  }

  internal func PrevGraphemeEnd(floor int32, end int32) int32 {
    if end <= floor { return floor }
    var prev = end - 1
    while prev > floor && (BoundaryFlags[prev] & GraphemeStartBit) == uint8(0) { prev-- }
    return prev
  }

  private func measureReshapedLineWidth(start int32, end int32) float32 {
    if Groups.Length == 1 {
      let style = Groups[0].Style
      return TextShaping.MeasureLineUncached(Text, start, end - start, style.FontFamily,
        style.FontSize, int32(style.FontWeight), style.FontStyle == FontStyle.Italic,
        style.LetterSpacing, int32(style.Direction), style.Language, nil)
    }
    var total = 0.0F
    var hasPrior = false
    var priorSpacing = 0.0F
    for group in Groups {
      let s0 = group.Start > start ? group.Start : start
      let s1 = group.End < end ? group.End : end
      if s1 <= s0 { continue }
      let style = group.Style
      if hasPrior && priorSpacing != 0.0F && (BoundaryFlags[s0] & GraphemeStartBit) != uint8(0) {
        total = total + priorSpacing
      }
      total = total + TextShaping.MeasureLineUncached(Text, s0, s1 - s0, style.FontFamily,
        style.FontSize, int32(style.FontWeight), style.FontStyle == FontStyle.Italic,
        style.LetterSpacing, group.EffectiveDirection, style.Language, nil)
      hasPrior = true
      priorSpacing = style.LetterSpacing
    }
    return total
  }

  internal func WrapLines(maxWidth float32, lines List[ParagraphWrappedLine],
    out cacheMin float32, out cacheMax float32) {
      lines.Clear()
      let len = Text.Length
      if len == 0 {
        lines.Add(ParagraphWrappedLine(0, 0))
        cacheMin = 0.0F
        cacheMax = Single.PositiveInfinity
        return
      }
      if maxWidth < 0.0F || TotalWidth <= maxWidth + WrapWidthEpsilon {
        lines.Add(ParagraphWrappedLine(0, len))
        cacheMin = TotalWidth
        cacheMax = Single.PositiveInfinity
        return
      }
      var minAcc = 0.0F
      var maxRej = Single.PositiveInfinity
      var cursor int32 = 0
      while cursor < len {
        var fit = cursor
        var preferred = -1
        var overflowed = false
        var prev = cursor
        var next = NextGraphemeEnd(cursor)
        while prev < len {
          let prevChar = Text[next - 1]
          if prevChar == ' ' || prevChar == '\t' {
            fit = next
            preferred = next
          } else {
            let width = MeasureSlice(cursor, next)
            let breakable = (BoundaryFlags[next] & CanBreakBit) != uint8(0)
            let exceeds = width > maxWidth
            if exceeds && fit != cursor {
              overflowed = true
              if width < maxRej { maxRej = width }
              break
            }
            if !exceeds {
              if width > minAcc { minAcc = width }
            } else if width < maxRej {
              maxRej = width
            }
            fit = next
            if breakable { preferred = next }
            overflowed = overflowed || exceeds
          }
          if next >= len { break }
          prev = next
          next = NextGraphemeEnd(next)
        }
        var lineEnd = overflowed && preferred > cursor ? preferred : fit
        if lineEnd <= cursor { lineEnd = NextGraphemeEnd(cursor) }
        while overflowed && lineEnd < len && lineEnd > cursor + 1
          && Text[lineEnd - 1] != ' ' && Text[lineEnd - 1] != '\t'
          && NeedsReshapeSlice(cursor, lineEnd) {
            let actual = measureReshapedLineWidth(cursor, lineEnd)
            if actual <= maxWidth {
              if actual > minAcc { minAcc = actual }
              break
            }
            if actual < maxRej { maxRej = actual }
            let stepped = PrevGraphemeEnd(cursor, lineEnd)
            if stepped <= cursor { break }
            lineEnd = stepped
          }
        lines.Add(ParagraphWrappedLine(cursor, lineEnd))
        cursor = lineEnd
      }
      cacheMin = minAcc
      cacheMax = maxRej
    }

  internal func NeedsReshapeSlice(lineStart int32, lineEnd int32) bool {
    let len = Text.Length
    if lineStart == 0 && lineEnd == len { return false }
    if HasBidiInfo || RightToLeft { return true }
    if (BoundaryFlags[lineStart] & ClusterBoundaryBit) == uint8(0)
      || (BoundaryFlags[lineEnd] & ClusterBoundaryBit) == uint8(0) {
        return true
      }
    if (BoundaryFlags[lineStart] & UnsafeBreakBit) != uint8(0)
      || (BoundaryFlags[lineEnd] & UnsafeBreakBit) != uint8(0) {
        return true
      }
    if lineStart > 0 && CrossesJoiningBoundary(lineStart) { return true }
    if lineEnd < len && CrossesJoiningBoundary(lineEnd) { return true }
    return false
  }

  private func CrossesJoiningBoundary(offset int32) bool {
    if ShapedParagraph.isBreakWhiteOrAsciiPunct(Text[offset - 1])
      || ShapedParagraph.isBreakWhiteOrAsciiPunct(Text[offset]) { return false }
    for run in Runs {
      if offset > run.LogicalStart && offset < run.LogicalEnd {
        return ShapedParagraph.isContextualJoiningScript(run.Script)
      }
    }
    return false
  }

  internal func MaterializePlainLine(lineStart int32, lineEnd int32) TextLine {
    let contentLen = lineEnd - lineStart
    let len = Text.Length
    let endsWithBreak = lineEnd >= len || (BoundaryFlags[lineEnd] & CanBreakBit) != uint8(0)
    let content = if contentLen == 0 { "" }
      else if lineStart == 0 && lineEnd == len { Text }
      else { Text.Substring(lineStart, contentLen) }
    let shaped = if contentLen == 0 {
      ShapedText("", List[ShapedRun](), 0.0F, BaseAscent, BaseDescent, RightToLeft)
    } else if NeedsReshapeSlice(lineStart, lineEnd) {
      TextAnalyses.ShapeLine(Paragraph, lineStart, lineEnd)
    } else {
      BuildSlicedShapedText(content, lineStart, lineEnd, RightToLeft)
    }
    return TextLine{
      Content: content,
      Shape: shaped,
      Width: shaped.Width,
      DisplayStart: Paragraph.Start + lineStart,
      DisplayEnd: Paragraph.Start + lineEnd,
      VisibleEnd: Paragraph.Start + lineEnd,
      RightToLeft: shaped.RightToLeft,
      EndsWithBreak: endsWithBreak,
    }
  }

  internal func BuildSlicedShapedText(text string, sliceStart int32, sliceEnd int32,
    lineRtl bool) ShapedText {
      let lineRuns = List[ShapedRun]()
      var cursor = 0.0F
      var priorSpacing = 0.0F
      var ascent = BaseAscent
      var descent = BaseDescent
      let wholeParagraph = sliceStart == 0 && sliceEnd == Text.Length
      for pRun in Runs {
        let s0 = pRun.LogicalStart > sliceStart ? pRun.LogicalStart : sliceStart
        let s1 = pRun.LogicalEnd < sliceEnd ? pRun.LogicalEnd : sliceEnd
        if s1 <= s0 { continue }
        let glyphCount = pRun.Glyphs.Length
        if glyphCount == 0 { continue }
        var leading = 0.0F
        if lineRuns.Count > 0 && priorSpacing != 0.0F && (BoundaryFlags[s0] & GraphemeStartBit) != uint8(0) {
          leading = priorSpacing
        }
        var g0 int32 = 0
        var g1 = glyphCount
        let exactFullRun = wholeParagraph && s0 == pRun.LogicalStart && s1 == pRun.LogicalEnd
        if !exactFullRun {
          while g0 < glyphCount && pRun.LogicalStart + int32(pRun.Clusters[g0]) < s0 { g0++ }
          g1 = g0
          while g1 < glyphCount && pRun.LogicalStart + int32(pRun.Clusters[g1]) < s1 { g1++ }
          if g1 <= g0 { continue }
        }
        let outCount = g1 - g0
        let outGlyphs = [outCount]uint32
        let outClusters = [outCount]uint32
        let outPoints = [outCount]TextPoint
        let base = cursor
        let originPen = exactFullRun ? 0.0F : pRun.PenX[g0]
        let endPen = if exactFullRun { pRun.Width }
          else if let penEndX = pRun.PenEndX { penEndX[g1 - 1] }
          else if g1 < glyphCount { pRun.PenX[g1] }
          else { pRun.Width }
        let sliceWidth = (endPen - originPen) + leading
        let shift = base + leading - originPen
        let clusterShift = uint32(s0 - pRun.LogicalStart)
        Array.Copy(pRun.Glyphs, g0, outGlyphs, 0, outCount)
        if clusterShift == 0u {
          Array.Copy(pRun.Clusters, g0, outClusters, 0, outCount)
        } else {
          for k in 0 ... outCount { outClusters[k] = pRun.Clusters[g0 + k] - clusterShift }
        }
        for k in 0 ... outCount {
          let p = pRun.Points[g0 + k]
          outPoints[k] = TextPoint(p.X + shift, p.Y)
        }
        if pRun.Ascent < ascent { ascent = pRun.Ascent }
        if pRun.Descent > descent { descent = pRun.Descent }
        let subText = s0 == 0 && s1 == Text.Length ? Text : Text.Substring(s0, s1 - s0)
        let visualStart = pRun.RightToLeft ? base + sliceWidth : base
        let visualEnd = pRun.RightToLeft ? base : base + sliceWidth
        lineRuns.Add(ShapedRun(subText, pRun.Family, outGlyphs, outPoints, outClusters,
          s0 - sliceStart, pRun.RightToLeft, visualStart, visualEnd, false, pRun.Lease.Duplicate()))
        cursor = cursor + sliceWidth
        priorSpacing = pRun.LetterSpacing
      }
      return ShapedText(text, lineRuns, cursor, ascent, descent, lineRtl)
    }

  internal func MaterializeRichLine(n Node, lineStart int32, lineEnd int32, baseStyle TextResolvedStyle,
    out richLine TextRichLine) TextLine {
      let contentLen = lineEnd - lineStart
      let content = lineStart == 0 && lineEnd == Text.Length ? Text : Text.Substring(lineStart, contentLen)
      let displayStart = Paragraph.Start + lineStart
      var ascent = BaseAscent
      var descent = BaseDescent
      var height = baseStyle.FontSize * baseStyle.LineHeight
      var paintTop = ascent
      var paintBottom = textDecorationBottom(baseStyle.Decoration, ascent, descent)
      richLine = TextRichLine(displayStart, 0.0F, ascent, descent, height)

      if contentLen == 0 {
        return TextLine{
          Content: "", Shape: nil, Width: 0.0F,
          DisplayStart: displayStart, DisplayEnd: displayStart, VisibleEnd: displayStart,
          RightToLeft: RightToLeft, EndsWithBreak: true,
        }
      }

      let useBidiFallback = HasBidiInfo || RightToLeft || NeedsReshapeSlice(lineStart, lineEnd)
        || hasSpanBoundaryInsideClusterOrRtl(lineStart, lineEnd)
      var lineRtl = RightToLeft
      if !useBidiFallback {
        richLine.Width = emitSlicedPaintSpans(this, lineStart, lineEnd, Paragraph.Start, richLine,
          ref ascent, ref descent, ref height, ref paintTop, ref paintBottom)
        finalizeRichLineMetrics(richLine, baseStyle, ascent, descent, height, paintTop, paintBottom)
      } else {
        lineRtl = materializeReshapedRichLine(n, content, displayStart, baseStyle, richLine)
      }
      return TextLine{
        Content: content, Shape: nil, Width: richLine.Width,
        DisplayStart: displayStart, DisplayEnd: Paragraph.Start + lineEnd,
        VisibleEnd: Paragraph.Start + lineEnd, RightToLeft: lineRtl,
        EndsWithBreak: lineEnd >= Text.Length || (BoundaryFlags[lineEnd] & CanBreakBit) != uint8(0),
      }
    }

  private func emitSlicedPaintSpans(source ShapedParagraph, lineStart int32, lineEnd int32,
    absBase int32, richLine TextRichLine, ref ascent float32, ref descent float32,
    ref height float32, ref paintTop float32, ref paintBottom float32) float32 {
      var lineX = 0.0F
      var hasPriorGlyphs = false
      var priorSpacing = 0.0F
      for span in source.PaintSpans {
        let s0 = span.Start > lineStart ? span.Start : lineStart
        let s1 = span.End < lineEnd ? span.End : lineEnd
        if s1 <= s0 { continue }
        let spanText = source.Text.Substring(s0, s1 - s0)
        let slice = source.BuildSlicedShapedText(spanText, s0, s1, false)
        var leading = 0.0F
        if hasPriorGlyphs && priorSpacing != 0.0F && slice.GlyphCount > 0
          && (source.BoundaryFlags[s0] & GraphemeStartBit) != uint8(0) {
          leading = priorSpacing
        }
        let runX = lineX + leading
        lineX = runX + slice.Width
        appendRichPaintRun(richLine, slice, runX, absBase + s0, s1 - s0, span.Style,
          ref ascent, ref descent, ref height, ref paintTop, ref paintBottom)
        if slice.GlyphCount > 0 {
          hasPriorGlyphs = true
          priorSpacing = span.Style.LetterSpacing
        }
      }
      return lineX
    }

  private func finalizeRichLineMetrics(richLine TextRichLine, baseStyle TextResolvedStyle,
    ascent float32, descent float32, height float32, paintTop float32, paintBottom float32) {
      richLine.Ascent = ascent
      richLine.Descent = descent
      richLine.Height = height
      let top = ascent < paintTop ? ascent : paintTop
      let metricBottom = textDecorationBottom(baseStyle.Decoration, ascent, descent)
      let bottom = metricBottom > paintBottom ? metricBottom : paintBottom
      richLine.PaintTop = top
      richLine.PaintBottom = bottom
    }

  private func hasSpanBoundaryInsideClusterOrRtl(lineStart int32, lineEnd int32) bool {
    if HasBidiInfo || RightToLeft { return PaintSpans.Length > 1 }
    for span in PaintSpans {
      if span.Start > lineStart && span.Start < lineEnd && isSplitOrUnsafe(span.Start) { return true }
      if span.End > lineStart && span.End < lineEnd && isSplitOrUnsafe(span.End) { return true }
    }
    return false
  }

  private func isSplitOrUnsafe(offset int32) bool ->
    (BoundaryFlags[offset] & ClusterBoundaryBit) == uint8(0)
      || (BoundaryFlags[offset] & UnsafeBreakBit) != uint8(0)

  private func appendRichPaintRun(richLine TextRichLine, slice ShapedText, x float32,
    absDisplayStart int32, displayLen int32, style TextResolvedStyle,
    ref ascent float32, ref descent float32, ref height float32,
    ref paintTop float32, ref paintBottom float32, useFontMetrics bool = false) {
      let ownsGlyphs = slice.GlyphCount > 0
      var decorationSegments []?float32 = nil
      if ownsGlyphs && style.Decoration != TextDecoration.None {
        if !useFontMetrics && !slice.HasRightToLeftRun && slice.Runs.Count == 1 {
          decorationSegments = []float32{0.0F, slice.Width}
        } else {
          let segments = slice.SelectionRects(0, displayLen)
          if segments.Length > 0 { decorationSegments = segments }
        }
      }
      let retained = TextPaintRun{
        Shape: slice, X: x, DisplayStart: absDisplayStart,
        DisplayLength: displayLen, Style: style,
      }
      if let segments = decorationSegments { retained.DecorationSegments = segments }
      richLine.Runs.Add(retained)
      if ownsGlyphs {
        let paintPad = textPaintPad(style.StrokeWidth, style.Shadows)
        if paintPad > richLine.PaintPad { richLine.PaintPad = paintPad }
        var runAscent = slice.Ascent
        var runDescent = slice.Descent
        if useFontMetrics {
          let metrics = TextShaping.Metrics(style.FontFamily, style.FontSize,
            int32(style.FontWeight), style.FontStyle == FontStyle.Italic)
          runAscent = metrics.Ascent
          runDescent = metrics.Descent
        }
        if runAscent < ascent { ascent = runAscent }
        if runDescent > descent { descent = runDescent }
        if slice.InkTop < paintTop { paintTop = slice.InkTop }
        if slice.InkBottom > paintBottom { paintBottom = slice.InkBottom }
        let decBottom = textDecorationBottom(style.Decoration, runAscent, runDescent)
        if decBottom > paintBottom { paintBottom = decBottom }
        let runHeight = style.FontSize * style.LineHeight
        if runHeight > height { height = runHeight }
      }
    }

  private func materializeReshapedRichLine(n Node, content string, displayStart int32,
    baseStyle TextResolvedStyle, richLine TextRichLine) bool {
      var ascent = richLine.Ascent
      var descent = richLine.Descent
      var height = richLine.Height
      var paintTop = ascent
      var paintBottom = textDecorationBottom(baseStyle.Decoration, ascent, descent)
      let lineParagraph = TextParagraphAnalysis(displayStart, displayStart + content.Length,
        content, TextShaping.ResolveParagraph(content, int32(baseStyle.Direction)),
        baseStyle.FontFamily, baseStyle.FontSize, baseStyle.FontWeight,
        baseStyle.FontStyle == FontStyle.Italic, baseStyle.LetterSpacing,
        baseStyle.Direction, baseStyle.Language)
      let ranges = PassiveTextPresentations.Read(n)
      using let lineShaped = ShapedParagraph.Build(lineParagraph, baseStyle, ranges, n)
      if !lineShaped.HasBidiInfo && !lineShaped.RightToLeft {
        richLine.Width = emitSlicedPaintSpans(lineShaped, 0, content.Length, displayStart, richLine,
          ref ascent, ref descent, ref height, ref paintTop, ref paintBottom)
      } else {
        using let baseLine = TextShaping.ShapeLine(content, 0, content.Length, baseStyle.FontFamily,
          baseStyle.FontSize, int32(baseStyle.FontWeight), baseStyle.FontStyle == FontStyle.Italic,
          baseStyle.LetterSpacing, int32(baseStyle.Direction), lineParagraph.Resolution, baseStyle.Language)
        var correction = 0.0F
        for span in lineShaped.PaintSpans {
          let style = span.Style
          let changedShape = TextResolvedStyles.AffectsWidth(baseStyle, style)
          let styledFull = if changedShape {
            TextLineShaper.Styled(content, lineParagraph.Resolution, baseStyle.Direction,
              0, content.Length, style)
          } else { baseLine }
          let endAffinity = span.End < content.Length
            ? int32(TextAffinity.Downstream) : int32(TextAffinity.Upstream)
          let baseStartX = baseLine.CaretX(span.Start, int32(TextAffinity.Downstream))
          let baseEndX = baseLine.CaretX(span.End, endAffinity)
          let natural = MathF.Abs(baseEndX - baseStartX)
          let runStartX = styledFull.CaretX(span.Start, int32(TextAffinity.Downstream))
          let runEndX = styledFull.CaretX(span.End, endAffinity)
          let actual = MathF.Abs(runEndX - runStartX)
          let baseLeft = baseStartX < baseEndX ? baseStartX : baseEndX
          let runLeft = runStartX < runEndX ? runStartX : runEndX
          let slice = styledFull.Slice(span.Start, span.End)
          if changedShape { styledFull.Dispose() }
          rebaseRichSlice(content, slice, span.Start, span.End, runLeft)
          appendRichPaintRun(richLine, slice, baseLeft + correction, displayStart + span.Start,
            span.End - span.Start, style, ref ascent, ref descent, ref height,
            ref paintTop, ref paintBottom, useFontMetrics: true)
          if slice.GlyphCount > 0 { correction = correction + actual - natural }
        }
        richLine.Width = baseLine.Width + correction
      }
      finalizeRichLineMetrics(richLine, baseStyle, ascent, descent, height, paintTop, paintBottom)
      return lineShaped.RightToLeft
    }

  private func rebaseRichSlice(content string, slice ShapedText, spanStart int32, spanEnd int32,
    runLeft float32) {
      for run in slice.Runs {
        let absStart = spanStart > run.LogicalStart ? spanStart : run.LogicalStart
        let oldEnd = run.LogicalStart + run.Text.Length
        let absEnd = spanEnd < oldEnd ? spanEnd : oldEnd
        let clusterShift = uint32(absStart - run.LogicalStart)
        run.Text = absEnd > absStart ? content.Substring(absStart, absEnd - absStart) : ""
        run.LogicalStart = absStart - spanStart
        if clusterShift != 0u {
          for k in 0 ... run.Clusters.Length { run.Clusters[k] = run.Clusters[k] - clusterShift }
        }
        if runLeft != 0.0F {
          for k in 0 ... run.Points.Length {
            let pt = run.Points[k]
            run.Points[k] = TextPoint(pt.X - runLeft, pt.Y)
          }
          run.VisualStart = run.VisualStart - runLeft
          run.VisualEnd = run.VisualEnd - runLeft
        }
      }
    }

  public func Dispose() {
    if disposed { return }
    disposed = true
    for run in Runs { run.Dispose() }
  }

  shared {
    @ThreadStatic
    private var clusterScratch []?ParagraphCluster

    private func rentClusters(len int32) []ParagraphCluster {
      var clusters []ParagraphCluster
      if len <= ClusterScratchRetainedCapacity {
        if let existing = clusterScratch {
          clusters = existing.Length >= len ? existing
            : [Math.Min(ClusterScratchRetainedCapacity, Math.Max(len, existing.Length * 2))]ParagraphCluster
        } else {
          clusters = [Math.Max(128, len)]ParagraphCluster
        }
        clusterScratch = clusters
      } else {
        clusters = [len]ParagraphCluster
      }
      for i in 0 ... len { clusters[i] = ParagraphCluster{ End: -1 } }
      return clusters
    }

    internal func Build(paragraph TextParagraphAnalysis, baseStyle TextResolvedStyle,
      ranges []?TextStyleRange, node Node?) ShapedParagraph {
        let text = paragraph.Text
        let len = text.Length
        var paintSpansArray []ParagraphPaintSpan
        var groupsArray []ParagraphShapeGroup
        if ranges == nil || ranges.Length == 0 || node == nil || len == 0 {
          paintSpansArray = [1]ParagraphPaintSpan{ParagraphPaintSpan(0, len, baseStyle)}
          groupsArray = [1]ParagraphShapeGroup{ParagraphShapeGroup(0, len, baseStyle, int32(baseStyle.Direction))}
        } else {
          let pRanges = ranges
          let paintSpans = List[ParagraphPaintSpan]()
          let groups = List[ParagraphShapeGroup]()
          var cursor int32 = 0
          while cursor < len {
            let abs = paragraph.Start + cursor
            var end = TextResolvedStyles.NextBoundary(pRanges, abs, paragraph.End) - paragraph.Start
            if end <= cursor { end = cursor + 1 }
            let style = TextResolvedStyles.At(node, pRanges, abs)
            paintSpans.Add(ParagraphPaintSpan(cursor, end, style))
            if groups.Count > 0 && !TextResolvedStyles.AffectsWidth(groups[groups.Count - 1].Style, style) {
              let last = groups[groups.Count - 1]
              groups[groups.Count - 1] = ParagraphShapeGroup(last.Start, end,
                last.Style, last.EffectiveDirection)
            } else {
              groups.Add(ParagraphShapeGroup(cursor, end, style, int32(style.Direction)))
            }
            cursor = end
          }
          paintSpansArray = paintSpans.ToArray()
          groupsArray = groups.ToArray()
        }

        let boundaryFlags = [len + 1]uint8
        boundaryFlags[0] = ClusterBoundaryBit
        boundaryFlags[len] = ClusterBoundaryBit
        let registryGeneration = FontRegistry.Generation
        let primary = TextShaping.ResolveCachedPrimary(baseStyle.FontFamily, int32(baseStyle.FontWeight),
          baseStyle.FontStyle == FontStyle.Italic, registryGeneration)
        let baseMetrics = TextShaping.MetricsFor(primary.Provider.Metrics, baseStyle.FontSize)
        let runs = List[ParagraphShapedRun]()
        let prefixWidth = [len + 1]float32
        var anySpacing = false
        for g in groupsArray {
          if g.Style.LetterSpacing != 0.0F {
            anySpacing = true
            break
          }
        }
        let leadingSpacing []?float32 = anySpacing ? [len + 1]float32 : nil
        if len == 0 {
          let rtl = paragraph.Resolution?.RightToLeft ?? (int32(paragraph.Direction) == TextShaping.DirectionRtl)
          primary.Dispose()
          return ShapedParagraph{
            Paragraph: paragraph, RightToLeft: rtl, HasBidiInfo: false,
            BaseAscent: baseMetrics.Ascent, BaseDescent: baseMetrics.Descent, TotalWidth: 0.0F,
            Groups: groupsArray, PaintSpans: paintSpansArray, Runs: runs,
            PrefixWidth: prefixWidth, LeadingSpacing: leadingSpacing, BoundaryFlags: boundaryFlags,
          }
        }

        LineBreakOpportunities.FillFlags(text, boundaryFlags, CanBreakBit)
        var rightToLeft = int32(paragraph.Direction) == TextShaping.DirectionRtl
        var hasBidiInfo = false
        let scratchOwner = TextShaping.AnalysisScratch()
        let scratch = scratchOwner.Rent(len)
        try {
          if Ascii.IsValid(text.AsSpan()) {
            var prevCr = false
            for i in 0 ... len {
              let ch = text[i]
              if !(prevCr && ch == '\n') { boundaryFlags[i] = boundaryFlags[i] | GraphemeStartBit }
              prevCr = ch == '\r'
            }
          } else {
            let gStarts = UnicodeGraphemes.Starts(text, scratch.BeginGraphemeScalars(len),
              scratch.BeginGlyphStarts(len))
            for idx in gStarts { boundaryFlags[idx] = boundaryFlags[idx] | GraphemeStartBit }
          }

          let scriptRuns = TextShaping.ScriptRunsFor(text, scratchOwner)
          let clusters = rentClusters(len)

          for gIdx in 0 ... groupsArray.Length {
            let group = groupsArray[gIdx]
            let gStyle = group.Style
            let usesBaseFace = gStyle.FontFamily == baseStyle.FontFamily
              && int32(gStyle.FontWeight) == int32(baseStyle.FontWeight)
              && (gStyle.FontStyle == FontStyle.Italic) == (baseStyle.FontStyle == FontStyle.Italic)
            let groupLease = if usesBaseFace { primary.Duplicate() }
            else {
              TextShaping.ResolveCachedPrimary(gStyle.FontFamily, int32(gStyle.FontWeight),
                gStyle.FontStyle == FontStyle.Italic, registryGeneration)
            }
            let groupFallbacks = scratch.BeginFallbackCandidates()
            try {
              let res = if gIdx == 0 && group.EffectiveDirection == int32(paragraph.Direction) {
                paragraph.Resolution ?? TextShaping.ResolveParagraph(text, group.EffectiveDirection)
              } else {
                TextShaping.ResolveParagraph(text, group.EffectiveDirection)
              }
              var ctx = TextShapeContext{
                Paragraph: text, Families: gStyle.FontFamily, Weight: int32(gStyle.FontWeight),
                Italic: gStyle.FontStyle == FontStyle.Italic, RegistryGeneration: registryGeneration,
                Size: gStyle.FontSize, LetterSpacing: gStyle.LetterSpacing, Language: gStyle.Language,
                Primary: groupLease, FallbackCandidates: groupFallbacks, Scratch: scratch,
                ScriptRuns: scriptRuns, ParagraphRuns: runs, BoundaryFlags: boundaryFlags,
                Clusters: clusters, Ascent: baseMetrics.Ascent, Descent: baseMetrics.Descent,
              }
              TextShaping.ShapeRange(ref ctx, group.Start, group.End - group.Start,
                group.EffectiveDirection, res, out var groupRtl, out var groupBidi)
              if gIdx == 0 { rightToLeft = groupRtl }
              if groupBidi { hasBidiInfo = true }
            } finally {
              for candidate in groupFallbacks { candidate.Dispose() }
              groupFallbacks.Clear()
              groupLease.Dispose()
            }
          }

          var cumWidth = 0.0F
          var seenGlyphCluster = false
          var priorSpacing = 0.0F
          var c int32 = 0
          while c < len {
            let cluster = clusters[c]
            let end = cluster.End
            if end > c {
              boundaryFlags[c] = boundaryFlags[c] | ClusterBoundaryBit
              boundaryFlags[end] = boundaryFlags[end] | ClusterBoundaryBit
              if (cluster.Flags & ClusterUnsafeBit) != uint8(0) {
                boundaryFlags[c] = boundaryFlags[c] | UnsafeBreakBit
                boundaryFlags[end] = boundaryFlags[end] | UnsafeBreakBit
              }
              let hasGlyph = (cluster.Flags & ClusterHasGlyphBit) != uint8(0)
              let spacing = if seenGlyphCluster && hasGlyph
                && (boundaryFlags[c] & GraphemeStartBit) != uint8(0) { priorSpacing } else { 0.0F }
              if hasGlyph {
                seenGlyphCluster = true
                priorSpacing = cluster.Spacing
              }
              if let leading = leadingSpacing { leading[c] = spacing }
              cumWidth = cumWidth + spacing + cluster.Advance
              for u in c + 1 ... end + 1 { prefixWidth[u] = cumWidth }
              c = end
            } else {
              prefixWidth[c + 1] = cumWidth
              c++
            }
          }

          primary.Dispose()
          return ShapedParagraph{
            Paragraph: paragraph, RightToLeft: rightToLeft, HasBidiInfo: hasBidiInfo,
            BaseAscent: baseMetrics.Ascent, BaseDescent: baseMetrics.Descent, TotalWidth: cumWidth,
            Groups: groupsArray, PaintSpans: paintSpansArray, Runs: runs,
            PrefixWidth: prefixWidth, LeadingSpacing: leadingSpacing, BoundaryFlags: boundaryFlags,
          }
        } catch (error Exception) {
          primary.Dispose()
          for run in runs { run.Dispose() }
          rethrow
        } finally {
          scratchOwner.Return(scratch)
        }
      }

    internal func AppendLeaf(ref ctx TextShapeContext, runStart int32, runLength int32, rtl bool,
      script uint32, selected TypefaceLease, source []VulkanTextGlyph, count int32) {
        if count == 0 { return }
        let outRuns = ctx.ParagraphRuns!!
        let boundaryFlags = ctx.BoundaryFlags!!
        let clusterTable = ctx.Clusters!!
        let letterSpacing = ctx.LetterSpacing
        let factor = ctx.Size / TextShaping.HbFixedScale
        let glyphs = [count]uint32
        let clusters = [count]uint32
        let points = [count]TextPoint
        let penX = [count]float32
        let penEndX []?float32 = if letterSpacing != 0.0F { [count]float32 } else { nil }
        var consumed = 0.0F
        var localPrior uint32 = 0u
        var hasLocalPrior = false
        for i in 0 ... count {
          let g = source[i]
          let cluster = g.Cluster
          glyphs[i] = g.GlyphId
          clusters[i] = cluster
          if hasLocalPrior && cluster != localPrior && letterSpacing != 0.0F
            && (boundaryFlags[runStart + int32(cluster)] & GraphemeStartBit) != uint8(0) {
            consumed = consumed + letterSpacing
          }
          penX[i] = consumed
          let xOffset = float32(g.XOffset) * factor
          let yOffset = float32(g.YOffset) * factor
          points[i] = TextPoint(consumed + xOffset, yOffset)
          consumed = consumed + MathF.Abs(float32(g.XAdvance) * factor)
          if let ends = penEndX { ends[i] = consumed }
          localPrior = cluster
          hasLocalPrior = true
        }
        recordClustersForLineBreak(runStart, runLength, count, source, factor, letterSpacing, clusterTable)
        let metrics = TextShaping.MetricsFor(selected.Provider.Metrics, ctx.Size)
        outRuns.Add(ParagraphShapedRun{
          LogicalStart: runStart, LogicalEnd: runStart + runLength, Script: script, RightToLeft: rtl,
          Family: selected.Family, LetterSpacing: letterSpacing, Width: consumed,
          Ascent: metrics.Ascent, Descent: metrics.Descent, Glyphs: glyphs, Clusters: clusters,
          Points: points, PenX: penX, PenEndX: penEndX, Lease: selected.Duplicate(),
        })
      }

    private func recordClustersForLineBreak(runStart int32, runLength int32, count int32,
      source []VulkanTextGlyph, factor float32, letterSpacing float32,
      clusters []ParagraphCluster) {
        let ascending = count <= 1 || source[0].Cluster <= source[count - 1].Cluster
        let step = ascending ? 1 : -1
        var g = ascending ? 0 : count - 1
        while g >= 0 && g < count {
          let relStart = int32(source[g].Cluster)
          var adv = 0.0F
          var flags = ClusterHasGlyphBit
          while g >= 0 && g < count && int32(source[g].Cluster) == relStart {
            adv = adv + MathF.Abs(float32(source[g].XAdvance) * factor)
            if (source[g].Flags & TextShaping.HbGlyphUnsafeToBreak) != 0u {
              flags = flags | ClusterUnsafeBit
            }
            g = g + step
          }
          let relEnd = g >= 0 && g < count ? int32(source[g].Cluster) : runLength
          let absStart = runStart + relStart
          let absEnd = runStart + relEnd
          if absStart >= 0 && absStart < clusters.Length && absEnd > absStart {
            clusters[absStart] = ParagraphCluster{
              End: absEnd, Advance: adv, Spacing: letterSpacing, Flags: flags,
            }
          }
        }
      }

    private func isBreakWhiteOrAsciiPunct(ch char) bool ->
      ch <= '\u007F' && !((ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9'))

    private func isContextualJoiningScript(script uint32) bool ->
      script == ScriptArabic || script == ScriptSyriac || script == ScriptNko
        || script == ScriptMandaic || script == ScriptMongolian || script == ScriptPhagsPa
        || script == ScriptAdlam || script == ScriptHanifiRohingya
  }
}
