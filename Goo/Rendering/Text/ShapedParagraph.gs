package Goo

import System
import System.Collections.Generic
import System.Text

internal data struct TextSubSpan(Start int32, End int32, Style TextResolvedStyle) { }
internal data struct ParagraphWrappedLine(Start int32, End int32) { }
internal data struct ParagraphCluster(End int32, Advance float32, Spacing float32, Unsafe bool) { }
internal data struct ParagraphShapedRun(LogicalStart int32, LogicalEnd int32, Script uint32,
  RightToLeft bool, Family string, LetterSpacing float32, Width float32, Ascent float32,
  Descent float32, Glyphs []uint32, Clusters []uint32, Points []TextPoint, PenX []float32,
  PenEndX []?float32, Lease TypefaceLease) { }

internal sealed class ShapedParagraph : IDisposable {
  internal const ClusterBoundaryBit uint8 = uint8(1)
  internal const UnsafeBreakBit uint8 = uint8(2)
  internal const CanBreakBit uint8 = uint8(4)
  internal const GraphemeStartBit uint8 = uint8(8)

  internal prop Paragraph TextParagraphAnalysis { get; init; }
  internal prop Text string { get -> Paragraph.Text }
  internal prop RightToLeft bool { get; init; }
  internal prop Groups []TextSubSpan { get; init; }
  internal prop Runs List[ParagraphShapedRun] { get; init; }
  private prop hasBidiInfo bool { get; init; }
  private prop baseAscent float32 { get; init; }
  private prop baseDescent float32 { get; init; }
  private prop totalWidth float32 { get; init; }
  private prop paintSpans []TextSubSpan { get; init; }
  private prop prefixWidth []float32 { get; init; }
  private prop leadingSpacing []?float32 { get; init; }
  private prop boundaryFlags []uint8 { get; init; }
  private var disposed bool

  private func hasFlag(i int32, bit uint8) bool -> (boundaryFlags[i] & bit) != uint8(0)
  private func isSp(ch char) bool -> ch == ' ' || ch == '\t'
  private func isSplit(i int32) bool -> !hasFlag(i, ClusterBoundaryBit) || hasFlag(i, UnsafeBreakBit)

  private func measureSlice(s int32, e int32) float32 ->
    e <= s ? 0.0F : MathF.Max(0.0F,
      prefixWidth[e] - prefixWidth[s] - (leadingSpacing != nil ? leadingSpacing[s] : 0.0F))

  internal func ComputeMinContentWidth() float32 {
    let len = Text.Length
    var maxW = 0.0F
    var ws = 0
    var gp = 0
    for i in 1 ... len + 1 {
      if i < len && !hasFlag(i, GraphemeStartBit) { continue }
      if i == len || hasFlag(i, CanBreakBit) {
        let end = isSp(Text[i - 1]) ? gp : i
        if end > ws { maxW = MathF.Max(maxW, measureSlice(ws, end)) }
        ws = i
      }
      gp = i
    }
    return maxW
  }

  private func nextGrapheme(s int32) int32 {
    var n = Math.Min(s + 1, Text.Length)
    while n < Text.Length && !hasFlag(n, GraphemeStartBit) { n++ }
    return n
  }

  private func measureReshaped(start int32, end int32) float32 {
    var total = 0.0F
    var pSp = 0.0F
    for g in Groups {
      let s0 = Math.Max(g.Start, start)
      let s1 = Math.Min(g.End, end)
      if s1 <= s0 { continue }
      let s = g.Style
      if pSp != 0.0F && hasFlag(s0, GraphemeStartBit) { total = total + pSp }
      total = total + TextShaping.MeasureLineUncached(Text, s0, s1 - s0, s.FontFamily, s.FontSize,
        int32(s.FontWeight), s.FontStyle == FontStyle.Italic, s.LetterSpacing,
        int32(s.Direction), s.Language, nil)
      pSp = s.LetterSpacing
    }
    return total
  }

  internal func WrapLines(maxWidth float32, lines List[ParagraphWrappedLine],
    out cacheMin float32, out cacheMax float32) {
    lines.Clear()
    let len = Text.Length
    if len == 0 || maxWidth < 0.0F || totalWidth <= maxWidth + 0.0001F {
      lines.Add(ParagraphWrappedLine(0, len))
      cacheMin = len == 0 ? 0.0F : totalWidth
      cacheMax = Single.PositiveInfinity
      return
    }
    var minAcc = 0.0F
    var maxRej = Single.PositiveInfinity
    var cur = 0
    while cur < len {
      var fit = cur
      var pref = -1
      var over = false
      var next = nextGrapheme(cur)
      while true {
        if isSp(Text[next - 1]) { pref = next } else {
          let w = measureSlice(cur, next)
          if w > maxWidth {
            maxRej = MathF.Min(maxRej, w)
            over = true
            if fit != cur { break }
          } else { minAcc = MathF.Max(minAcc, w) }
          if hasFlag(next, CanBreakBit) { pref = next }
        }
        fit = next
        if next >= len { break }
        next = nextGrapheme(next)
      }
      var end = over && pref > cur ? pref : fit > cur ? fit : nextGrapheme(cur)
      while over && end < len && end > cur + 1 && !isSp(Text[end - 1]) && needsReshape(cur, end) {
        let actual = measureReshaped(cur, end)
        if actual <= maxWidth {
          minAcc = MathF.Max(minAcc, actual)
          break
        }
        maxRej = MathF.Min(maxRej, actual)
        var step = end - 1
        while step > cur && !hasFlag(step, GraphemeStartBit) { step-- }
        if step <= cur { break }
        end = step
      }
      lines.Add(ParagraphWrappedLine(cur, end))
      cur = end
    }
    cacheMin = minAcc
    cacheMax = maxRej
  }

  private func needsReshape(s int32, e int32) bool ->
    !(s == 0 && e == Text.Length) && (hasBidiInfo || RightToLeft || isSplit(s) || isSplit(e)
      || (s > 0 && crossesJoin(s)) || (e < Text.Length && crossesJoin(e)))

  private func crossesJoin(off int32) bool {
    if isAsciiSep(Text[off - 1]) || isAsciiSep(Text[off]) { return false }
    for r in Runs {
      if off > r.LogicalStart && off < r.LogicalEnd {
        return Array.IndexOf(ShapedParagraph.joinScripts, r.Script) >= 0
      }
    }
    return false
  }

  private func makeLine(content string, shape ShapedText?, w float32, s int32, e int32, r bool) TextLine ->
    TextLine{ Content: content, Shape: shape, Width: w, DisplayStart: Paragraph.Start + s,
      DisplayEnd: Paragraph.Start + e, VisibleEnd: Paragraph.Start + e, RightToLeft: r,
      EndsWithBreak: e >= Text.Length || hasFlag(e, CanBreakBit) }

  internal func MaterializePlainLine(lineStart int32, lineEnd int32) TextLine {
    let n = lineEnd - lineStart
    let text = n == 0 ? "" : lineStart == 0 && lineEnd == Text.Length ? Text : Text.Substring(lineStart, n)
    let shaped = n == 0 ? ShapedText("", List[ShapedRun](), 0.0F, baseAscent, baseDescent, RightToLeft)
      : needsReshape(lineStart, lineEnd) ? TextAnalyses.ShapeLine(Paragraph, lineStart, lineEnd)
      : sliceShaped(text, lineStart, lineEnd, RightToLeft)
    return makeLine(text, shaped, shaped.Width, lineStart, lineEnd, shaped.RightToLeft)
  }

  private func sliceShaped(text string, sStart int32, sEnd int32, rtl bool) ShapedText {
    let outRuns = List[ShapedRun]()
    var cur = 0.0F
    var pSp = 0.0F
    var asc = baseAscent
    var desc = baseDescent
    let whole = sStart == 0 && sEnd == Text.Length
    for r in Runs {
      let s0 = Math.Max(r.LogicalStart, sStart)
      let s1 = Math.Min(r.LogicalEnd, sEnd)
      let gLen = r.Glyphs.Length
      if s1 <= s0 || gLen == 0 { continue }
      let lead = pSp != 0.0F && hasFlag(s0, GraphemeStartBit) ? pSp : 0.0F
      var g0 = 0
      var g1 = gLen
      if !(whole && s0 == r.LogicalStart && s1 == r.LogicalEnd) {
        while g0 < gLen && r.LogicalStart + int32(r.Clusters[g0]) < s0 { g0++ }
        g1 = g0
        while g1 < gLen && r.LogicalStart + int32(r.Clusters[g1]) < s1 { g1++ }
        if g1 <= g0 { continue }
      }
      let n = g1 - g0
      let og = r.Glyphs.AsSpan(g0, n).ToArray()
      let cs = uint32(s0 - r.LogicalStart)
      let oc = cs == 0u ? r.Clusters.AsSpan(g0, n).ToArray() : [n]uint32
      if cs != 0u { for k in 0 ... n { oc[k] = r.Clusters[g0 + k] - cs } }
      let op = [n]TextPoint
      let oPen = r.PenX[g0]
      let ePen = g1 == gLen ? r.Width : r.PenEndX != nil ? r.PenEndX[g1 - 1] : r.PenX[g1]
      let sw = ePen - oPen + lead
      for k in 0 ... n { op[k] = TextPoint(r.Points[g0 + k].X + cur + lead - oPen, r.Points[g0 + k].Y) }
      asc = MathF.Min(asc, r.Ascent)
      desc = MathF.Max(desc, r.Descent)
      outRuns.Add(ShapedRun(s0 == 0 && s1 == Text.Length ? Text : Text.Substring(s0, s1 - s0),
        r.Family, og, op, oc, s0 - sStart, r.RightToLeft,
        r.RightToLeft ? cur + sw : cur, r.RightToLeft ? cur : cur + sw, r.Lease.Duplicate()))
      cur = cur + sw
      pSp = r.LetterSpacing
    }
    return ShapedText(text, outRuns, cur, asc, desc, rtl)
  }

  internal func MaterializeRichLine(n Node, lineStart int32, lineEnd int32,
    baseStyle TextResolvedStyle, out richLine TextRichLine) TextLine {
    let len = lineEnd - lineStart
    let text = lineStart == 0 && lineEnd == Text.Length ? Text : Text.Substring(lineStart, len)
    let disp = Paragraph.Start + lineStart
    richLine = TextRichLine(disp, 0.0F, baseAscent, baseDescent, baseStyle.FontSize * baseStyle.LineHeight)
    richLine.PaintTop = baseAscent
    richLine.PaintBottom = textDecorationBottom(baseStyle.Decoration, baseAscent, baseDescent)
    if len == 0 { return makeLine("", nil, 0.0F, lineStart, lineEnd, RightToLeft) }
    let useBidi = hasBidiInfo || RightToLeft || needsReshape(lineStart, lineEnd) || Array.Exists(paintSpans,
      (sp TextSubSpan) -> { return (sp.Start > lineStart && sp.Start < lineEnd && isSplit(sp.Start))
        || (sp.End > lineStart && sp.End < lineEnd && isSplit(sp.End)) })
    var rtl = RightToLeft
    if !useBidi { richLine.Width = emitSpans(lineStart, lineEnd, Paragraph.Start, richLine) }
    else { rtl = materializeReshapedRich(n, text, disp, baseStyle, richLine) }
    richLine.PaintTop = MathF.Min(richLine.Ascent, richLine.PaintTop)
    richLine.PaintBottom = MathF.Max(
      textDecorationBottom(baseStyle.Decoration, richLine.Ascent, richLine.Descent), richLine.PaintBottom)
    return makeLine(text, nil, richLine.Width, lineStart, lineEnd, rtl)
  }

  private func emitSpans(s int32, e int32, absBase int32, richLine TextRichLine) float32 {
    var x = 0.0F
    var pSp = 0.0F
    for sp in paintSpans {
      let s0 = Math.Max(sp.Start, s)
      let s1 = Math.Min(sp.End, e)
      if s1 <= s0 { continue }
      let slice = sliceShaped(Text.Substring(s0, s1 - s0), s0, s1, false)
      let rx = x + (pSp != 0.0F && slice.GlyphCount > 0 && hasFlag(s0, GraphemeStartBit) ? pSp : 0.0F)
      x = rx + slice.Width
      appendRichRun(richLine, slice, rx, absBase + s0, s1 - s0, sp.Style)
      if slice.GlyphCount > 0 { pSp = sp.Style.LetterSpacing }
    }
    return x
  }

  private func appendRichRun(rl TextRichLine, slice ShapedText, x float32, dispStart int32,
    dispLen int32, style TextResolvedStyle, useFontMetrics bool = false) {
    let hasG = slice.GlyphCount > 0
    let run = TextPaintRun{ Shape: slice, X: x, DisplayStart: dispStart, DisplayLength: dispLen, Style: style }
    if hasG && style.Decoration != TextDecoration.None {
      let segs = !useFontMetrics && !slice.HasRightToLeftRun && slice.Runs.Count == 1
        ? []float32{0.0F, slice.Width} : slice.SelectionRects(0, dispLen)
      if segs.Length > 0 { run.DecorationSegments = segs }
    }
    rl.Runs.Add(run)
    if !hasG { return }
    rl.PaintPad = MathF.Max(rl.PaintPad, textPaintPad(style.StrokeWidth, style.Shadows))
    let m = useFontMetrics ? TextShaping.Metrics(style.FontFamily, style.FontSize, int32(style.FontWeight),
      style.FontStyle == FontStyle.Italic) : TextFontMetrics(slice.Ascent, slice.Descent)
    rl.Ascent = MathF.Min(rl.Ascent, m.Ascent)
    rl.Descent = MathF.Max(rl.Descent, m.Descent)
    rl.PaintTop = MathF.Min(rl.PaintTop, slice.Ascent)
    rl.PaintBottom = MathF.Max(rl.PaintBottom,
      MathF.Max(slice.Descent, textDecorationBottom(style.Decoration, m.Ascent, m.Descent)))
    rl.Height = MathF.Max(rl.Height, style.FontSize * style.LineHeight)
  }

  private func materializeReshapedRich(n Node, text string, dispStart int32,
    baseStyle TextResolvedStyle, rl TextRichLine) bool {
    let italic = baseStyle.FontStyle == FontStyle.Italic
    let lp = TextParagraphAnalysis(dispStart, dispStart + text.Length, text,
      TextShaping.ResolveParagraph(text, int32(baseStyle.Direction)), baseStyle.FontFamily, baseStyle.FontSize,
      baseStyle.FontWeight, italic, baseStyle.LetterSpacing, baseStyle.Direction, baseStyle.Language)
    using let ls = ShapedParagraph.Build(lp, baseStyle, PassiveTextPresentations.Read(n), n)
    if !ls.hasBidiInfo && !ls.RightToLeft {
      rl.Width = ls.emitSpans(0, text.Length, dispStart, rl)
      return ls.RightToLeft
    }
    using let baseLine = TextShaping.ShapeLine(text, 0, text.Length, baseStyle.FontFamily, baseStyle.FontSize,
      int32(baseStyle.FontWeight), italic, baseStyle.LetterSpacing, int32(baseStyle.Direction),
      lp.Resolution, baseStyle.Language)
    var corr = 0.0F
    let down = int32(TextAffinity.Downstream)
    for sp in ls.paintSpans {
      let chg = TextResolvedStyles.AffectsWidth(baseStyle, sp.Style)
      let full = chg ? TextLineShaper.Styled(text, lp.Resolution, baseStyle.Direction, 0, text.Length,
        sp.Style) : baseLine
      let eAff = sp.End < text.Length ? down : int32(TextAffinity.Upstream)
      let b0 = baseLine.CaretX(sp.Start, down)
      let b1 = baseLine.CaretX(sp.End, eAff)
      let r0 = full.CaretX(sp.Start, down)
      let r1 = full.CaretX(sp.End, eAff)
      let slice = full.Slice(sp.Start, sp.End)
      if chg { full.Dispose() }
      let left = MathF.Min(r0, r1)
      for r in slice.Runs {
        let a0 = Math.Max(sp.Start, r.LogicalStart)
        let a1 = Math.Min(sp.End, r.LogicalStart + r.Text.Length)
        let cs = uint32(a0 - r.LogicalStart)
        r.Text = a1 > a0 ? text.Substring(a0, a1 - a0) : ""
        r.LogicalStart = a0 - sp.Start
        if cs != 0u { for k in 0 ... r.Clusters.Length { r.Clusters[k] = r.Clusters[k] - cs } }
        if left != 0.0F {
          for k in 0 ... r.Points.Length { r.Points[k] = TextPoint(r.Points[k].X - left, r.Points[k].Y) }
          r.VisualStart = r.VisualStart - left
          r.VisualEnd = r.VisualEnd - left
        }
      }
      appendRichRun(rl, slice, MathF.Min(b0, b1) + corr, dispStart + sp.Start, sp.End - sp.Start,
        sp.Style, useFontMetrics: true)
      if slice.GlyphCount > 0 { corr = corr + MathF.Abs(r1 - r0) - MathF.Abs(b1 - b0) }
    }
    rl.Width = baseLine.Width + corr
    return ls.RightToLeft
  }

  public func Dispose() {
    if disposed { return }
    disposed = true
    for r in Runs { r.Lease.Dispose() }
  }

  shared {
    internal func Build(paragraph TextParagraphAnalysis, baseStyle TextResolvedStyle,
      ranges []?TextStyleRange, node Node?) ShapedParagraph {
      let text = paragraph.Text
      let len = text.Length
      var spans = []TextSubSpan{TextSubSpan(0, len, baseStyle)}
      var groups = spans
      if ranges != nil && ranges.Length != 0 && node != nil && len != 0 {
        let ps = List[TextSubSpan]()
        let gs = List[TextSubSpan]()
        var cur = 0
        while cur < len {
          let end = Math.Max(cur + 1,
            TextResolvedStyles.NextBoundary(ranges, paragraph.Start + cur, paragraph.End) - paragraph.Start)
          let st = TextResolvedStyles.At(node, ranges, paragraph.Start + cur)
          ps.Add(TextSubSpan(cur, end, st))
          if gs.Count > 0 && !TextResolvedStyles.AffectsWidth(gs[gs.Count - 1].Style, st) {
            gs[gs.Count - 1] = TextSubSpan(gs[gs.Count - 1].Start, end, gs[gs.Count - 1].Style)
          } else { gs.Add(TextSubSpan(cur, end, st)) }
          cur = end
        }
        spans = ps.ToArray()
        groups = gs.ToArray()
      }
      let flags = [len + 1]uint8
      flags[0] = ClusterBoundaryBit
      flags[len] = ClusterBoundaryBit
      let gen = FontRegistry.Generation
      let baseM = TextShaping.Metrics(baseStyle.FontFamily, baseStyle.FontSize,
        int32(baseStyle.FontWeight), baseStyle.FontStyle == FontStyle.Italic)
      let runs = List[ParagraphShapedRun]()
      let prefix = [len + 1]float32
      let leading []?float32 = Array.Exists(groups,
        (g TextSubSpan) -> { return g.Style.LetterSpacing != 0.0F }) ? [len + 1]float32 : nil
      var rtl = paragraph.Resolution?.RightToLeft ?? (int32(paragraph.Direction) == TextShaping.DirectionRtl)
      var hasBidi = false
      var cumW = 0.0F
      if len > 0 {
        LineBreakOpportunities.FillFlags(text, flags, CanBreakBit)
        let owner = TextShaping.AnalysisScratch()
        let scratch = owner.Rent(len)
        try {
          for i in UnicodeGraphemes.Starts(text, scratch.BeginGraphemeScalars(len),
            scratch.BeginGlyphStarts(len)) { flags[i] = flags[i] | GraphemeStartBit }
          let sRuns = TextShaping.ScriptRunsFor(text, owner)
          let clusters = [len]ParagraphCluster
          for gi in 0 ... groups.Length {
            let g = groups[gi]
            let s = g.Style
            let dir = int32(s.Direction)
            using let lease = TextShaping.ResolveCachedPrimary(s.FontFamily, int32(s.FontWeight),
              s.FontStyle == FontStyle.Italic, gen)
            var ctx = TextShapeContext{ Paragraph: text, Primary: lease, Scratch: scratch, ScriptRuns: sRuns,
              Spec: TextSubShapeSpec(s.FontFamily, s.FontSize, int32(s.FontWeight),
                s.FontStyle == FontStyle.Italic, s.LetterSpacing, dir, s.Language), ParagraphRuns: runs,
              BoundaryFlags: flags, Clusters: clusters, Ascent: baseM.Ascent, Descent: baseM.Descent }
            TextShaping.ShapeRange(ref ctx, g.Start, g.End - g.Start, dir,
              gi == 0 && dir == int32(paragraph.Direction) ? paragraph.Resolution : nil,
              out var gRtl, out var gBidi)
            if gi == 0 { rtl = gRtl }
            if gBidi { hasBidi = true }
          }
          var pSp = 0.0F
          var c = 0
          while c < len {
            let cl = clusters[c]
            if cl.End <= c {
              prefix[c + 1] = cumW
              c++
              continue
            }
            let bit = cl.Unsafe ? (ClusterBoundaryBit | UnsafeBreakBit) : ClusterBoundaryBit
            flags[c] = flags[c] | bit
            flags[cl.End] = flags[cl.End] | bit
            let sp = pSp != 0.0F && (flags[c] & GraphemeStartBit) != uint8(0) ? pSp : 0.0F
            pSp = cl.Spacing
            if let ld = leading { ld[c] = sp }
            cumW = cumW + sp + cl.Advance
            for u in c + 1 ... cl.End + 1 { prefix[u] = cumW }
            c = cl.End
          }
        } catch (error Exception) {
          for r in runs { r.Lease.Dispose() }
          rethrow
        } finally { owner.Return(scratch) }
      }
      return ShapedParagraph{ Paragraph: paragraph, RightToLeft: rtl, hasBidiInfo: hasBidi,
        baseAscent: baseM.Ascent, baseDescent: baseM.Descent, totalWidth: cumW, Groups: groups,
        paintSpans: spans, Runs: runs, prefixWidth: prefix, leadingSpacing: leading, boundaryFlags: flags }
    }

    internal func RecordClusters(runStart int32, runLen int32, count int32, source []VulkanTextGlyph,
      factor float32, spacing float32, clusters []ParagraphCluster) {
      let asc = count <= 1 || source[0].Cluster <= source[count - 1].Cluster
      var g = asc ? 0 : count - 1
      while g >= 0 && g < count {
        let rs = int32(source[g].Cluster)
        var adv = 0.0F
        var unsafeBreak = false
        while g >= 0 && g < count && int32(source[g].Cluster) == rs {
          adv = adv + MathF.Abs(float32(source[g].XAdvance) * factor)
          unsafeBreak = unsafeBreak || (source[g].Flags & 1u) != 0u
          g = g + (asc ? 1 : -1)
        }
        let a0 = runStart + rs
        let a1 = runStart + (g >= 0 && g < count ? int32(source[g].Cluster) : runLen)
        if a0 >= 0 && a0 < clusters.Length && a1 > a0 {
          clusters[a0] = ParagraphCluster(a1, adv, spacing, unsafeBreak)
        }
      }
    }

    private let joinScripts []uint32 = []uint32{0x41726162u, 0x53797263u, 0x4E6B6F6Fu,
      0x4D616E64u, 0x4D6F6E67u, 0x50686167u, 0x41646C6Du, 0x526F6867u}
  }
}

private func isAsciiSep(ch char) bool ->
  ch <= '\u007F' && !((ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9'))
