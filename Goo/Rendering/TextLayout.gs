package Goo

import System
import System.Collections.Generic
import System.Threading

internal data struct TextRichKey(Signature uint64, BaseColor Color, BaseDecoration TextDecoration,
  BaseStrokeWidth float32, BaseStrokeColor Color, RootFontSize float32)
internal data struct TextLayoutKey(Content string, Font RenderSubFontKey, FontGen uint64,
  MaxLines int32, LineHeight float64, Policy int32)

internal class TextLine {
  internal var Content string = ""
  internal var Shape ShapedText?
  internal var Width float32
  internal var WidthLimit float32 = Single.PositiveInfinity
  internal var DisplayStart int32
  internal var DisplayEnd int32
  internal var VisibleEnd int32
  internal var RightToLeft bool
  internal var EndsWithBreak bool
  internal prop DisplayWidth float32 { get -> Shape?.Width ?? Width }
}

internal class TextLayout {
  private var minWidth float32 = -1.0F
  internal var References int32 = 1
  internal var Key TextLayoutKey
  internal prop FontRegistryGeneration uint64 { get -> Key.FontGen }
  internal prop FontSize float32 { get -> Key.Font.Size }
  internal var MaxWidth float32
  internal var RichKey TextRichKey
  internal var RichRanges []?TextStyleRange
  internal var RichBaseShadows []?BoxShadow
  internal var CacheMinWidth float32
  internal var CacheMaxWidth float32 = Single.PositiveInfinity
  internal var WidthLimit float32 = Single.PositiveInfinity
  internal var EstimatedBytes int64
  internal var Rich TextRichLayout?
  internal let Lines List[TextLine] = List[TextLine]()
  internal var Ascent float32
  internal var Descent float32
  internal var Width float32
  internal var Height float32
  internal var Clamped bool
  internal prop Content string { get -> Key.Content }
  internal prop LetterSpacing float32 { get -> Key.Font.Spacing }
  internal prop MinWidth float32 {
    get {
      let cur = Volatile.Read(in minWidth)
      if cur >= 0.0F { return cur }
      let v = TextLayouts.ComputeLazyMinWidth(this)
      Volatile.Write(ref minWidth, v)
      return v
    }
    set -> Volatile.Write(ref minWidth, value)
  }
}

private func findNodeCached(n Node, maxWidth float32, ranges []?TextStyleRange,
  sig uint64, rootSize float32, promote bool) TextLayout? {
  if let c = n.TextLayout && TextLayouts.matches(c, n, maxWidth, ranges, sig, rootSize) { return c }
  if let p = n.PriorTextLayout && TextLayouts.matches(p, n, maxWidth, ranges, sig, rootSize) {
    if promote {
      n.PriorTextLayout = n.TextLayout
      n.TextLayout = p
    }
    return p
  }
  if let cache = n.TextLayoutCache {
    for c in cache {
      if !TextLayouts.matches(c, n, maxWidth, ranges, sig, rootSize) { continue }
      if promote { n.TextLayout = c }
      return c
    }
  }
  return nil
}

private func findSharedLocked(n Node, maxWidth float32, ranges []?TextStyleRange,
  sig uint64, rootSize float32) TextLayout? {
  if !TextLayouts.sharedLayouts.TryGetValue(n.Content, out var bucket) { return nil }
  for node in bucket {
    if !TextLayouts.matches(node.Value, n, maxWidth, ranges, sig, rootSize) { continue }
    if !Object.ReferenceEquals(TextLayouts.sharedLru.First, node) {
      TextLayouts.sharedLru.Remove(node)
      TextLayouts.sharedLru.AddFirst(node)
    }
    Interlocked.Increment(ref node.Value.References)
    return node.Value
  }
  return nil
}

private func sharedLayout(n Node, maxWidth float32, ranges []?TextStyleRange,
  sig uint64, rootSize float32) TextLayout {
  TextLayouts.sharedLock.Enter()
  try {
    if let hit = findSharedLocked(n, maxWidth, ranges, sig, rootSize) {
      TextLayouts.sharedHits++
      return hit
    }
    TextLayouts.sharedMisses++
  } finally { TextLayouts.sharedLock.Exit() }
  let built = TextLayouts.build(n, maxWidth, ranges, sig, rootSize)
  if built.EstimatedBytes > TextLayouts.MaxSharedLayoutBytes / 2L { return built }
  var (displaced, winner) = (cast[List[TextLayout]?](nil), built)
  TextLayouts.sharedLock.Enter()
  try {
    if let existing = findSharedLocked(n, maxWidth, ranges, sig, rootSize) { winner = existing }
    else {
      while TextLayouts.sharedBytes + built.EstimatedBytes > TextLayouts.MaxSharedLayoutBytes {
        guard let tail = TextLayouts.sharedLru.Last else { break }
        TextLayouts.sharedLru.RemoveLast()
        let ret = tail.Value
        if TextLayouts.sharedLayouts.TryGetValue(ret.Content, out var b) {
          b.Remove(tail)
          if b.Count == 0 { TextLayouts.sharedLayouts.Remove(ret.Content) }
        }
        TextLayouts.sharedBytes -= ret.EstimatedBytes
        TextLayouts.sharedEvictions++
        (displaced ??= List[TextLayout]()).Add(ret)
      }
      let entry = TextLayouts.sharedLru.AddFirst(built)
      if !TextLayouts.sharedLayouts.TryGetValue(built.Content, out var list) {
        list = List[LinkedListNode[TextLayout]]()
        TextLayouts.sharedLayouts.Add(built.Content, list)
      }
      list.Add(entry)
      TextLayouts.sharedBytes += built.EstimatedBytes
      Interlocked.Increment(ref built.References)
    }
  } finally { TextLayouts.sharedLock.Exit() }
  if !Object.ReferenceEquals(winner, built) { TextLayouts.dispose(built) }
  if let retired = displaced { for item in retired { TextLayouts.dispose(item) } }
  return winner
}

private func materializeLine(n Node, res TextLayout, sp ShapedParagraph, s int32, e int32,
  baseStyle TextResolvedStyle) TextLine {
  if let rich = res.Rich {
    let line = sp.MaterializeRichLine(n, s, e, baseStyle, out var rl)
    rich.Lines.Add(rl)
    return line
  }
  return sp.MaterializePlainLine(s, e)
}

private func makeLayoutKey(n Node) TextLayoutKey -> TextLayoutKey(n.Content,
  RenderSubFontKey.From(n), FontRegistry.Generation, n.TextMaxLines, n.LineHeight, TextLayouts.textPolicy(n))

private func makeRichKey(n Node, sig uint64, rootSize float32) TextRichKey ->
  TextRichKey(sig, n.Color, n.TextDecoration, n.TextStrokeWidth.PxValue, n.TextStrokeColor, rootSize)

private func ellipsizePlain(n Node, text string, dir int32, maxWidth float32,
  existing ShapedText?, out limit float32, out display string) ShapedText {
  limit = Single.PositiveInfinity
  let (fs, ls) = (TextLayouts.fontSize(n), TextLayouts.letterSpacing(n))
  let it = n.FontStyle == FontStyle.Italic
  display = maxWidth < 0.0F ? text + "\u2026"
    : TextShaping.Ellipsize(text, n.FontFamily, fs, int32(n.FontWeight), it, ls, dir,
      maxWidth, out limit, n.Language, existing)
  existing?.Dispose()
  return TextShaping.Shape(display, n.FontFamily, fs, int32(n.FontWeight), it, ls, dir, n.Language)
}

private func makeLine(content string, shape ShapedText?, width float32, widthLimit float32,
  start int32, end int32, visibleEnd int32, rtl bool) TextLine -> TextLine{
  Content: content, Shape: shape, Width: width, WidthLimit: widthLimit,
  DisplayStart: start, DisplayEnd: end, VisibleEnd: visibleEnd, RightToLeft: rtl,
}

private func buildNoWrapLine(n Node, sp ShapedParagraph, baseStyle TextResolvedStyle,
  ranges []?TextStyleRange, maxWidth float32, out widthLimit float32,
  out minWidth float32, out richLine TextRichLine?) TextLine {
  let (text, start) = (sp.Text, sp.Paragraph.Start)
  let end = start + text.Length
  let (canEllip, isRich) = (n.TextTrimming == TextTrimming.Ellipsis && maxWidth >= 0.0F, ranges != nil)
  widthLimit = Single.PositiveInfinity
  richLine = nil
  var fullRich TextRichLine? = nil
  let whole = if isRich {
    let l = sp.MaterializeRichLine(n, 0, text.Length, baseStyle, out var fr)
    fullRich = fr
    l
  } else if canEllip { TextLayouts.shape(n, sp.Paragraph, 0, text.Length) }
    else { sp.MaterializePlainLine(0, text.Length) }
  let w = isRich ? fullRich!!.Width : whole.Width
  if !canEllip || w <= maxWidth {
    richLine = fullRich
    minWidth = n.TextTrimming == TextTrimming.Fade && maxWidth >= 0.0F ? MathF.Min(w, maxWidth) : w
    return whole
  }
  if !isRich {
    let s = ellipsizePlain(n, text, TextShaping.BaseDirection(text, int32(n.Direction)),
      maxWidth, whole.Shape, out var lim, out var d)
    widthLimit = MathF.Min(lim, w)
    minWidth = d == text ? w : maxWidth
    return makeLine(d, s, w, widthLimit, start, end, d == text ? end : start + d.Length - 1, s.RightToLeft)
  }
  disposeRichLine(fullRich!!)
  let el = ellipsizeRichLine(n, makeLine(text, nil, whole.Width, Single.PositiveInfinity,
    start, end, end, whole.RightToLeft), start, maxWidth)
  let br = makeRichLine(n, el, start)
  richLine = br
  minWidth = el.Content == text ? br.Width : maxWidth
  widthLimit = maxWidth
  return makeLine(el.Content, nil, MathF.Max(whole.Width, br.Width), maxWidth, start, end,
    el.Content == text ? end : start + el.Content.Length - 1, whole.RightToLeft)
}

private func accumulateWidths(shaped ShapedText, baseOffset int32, widthAt []float32) {
  for run in shaped.Runs {
    let count = run.Glyphs.Length
    if count == 0 { continue }
    let (off, total) = (baseOffset + run.LogicalStart, MathF.Abs(run.VisualEnd - run.VisualStart))
    if !run.RightToLeft {
      let prevX = MathF.Min(run.VisualStart, run.VisualEnd)
      var g int32 = 0
      while g < count {
        let cs = int32(run.Clusters[g])
        let penStart = g == 0 ? prevX : run.Points[g].X
        var ng = g + 1
        while ng < count && int32(run.Clusters[ng]) == cs { ng++ }
        let penEnd = ng < count ? run.Points[ng].X : prevX + total
        if penEnd > penStart && off + cs >= 0 && off + cs < widthAt.Length {
          widthAt[off + cs] += penEnd - penStart
        }
        g = ng
      }
    } else {
      let span = run.Text.Length > 0 ? total / float32(run.Text.Length) : total
      for g in 0 ... count {
        let t = off + int32(run.Clusters[g])
        if t >= 0 && t < widthAt.Length { widthAt[t] += span }
      }
    }
  }
}

private func makeRichLine(n Node, line TextLine, displayStart int32) TextRichLine {
  let base = TextResolvedStyles.Base(n)
  if line.Content.Length == 0 {
    let m = TextShaping.Metrics(base.FontFamily, base.FontSize,
      int32(base.FontWeight), base.FontStyle == FontStyle.Italic)
    return TextRichLine(displayStart, line.DisplayWidth, m.Ascent, m.Descent, base.FontSize * base.LineHeight)
  }
  let temp = TextParagraphAnalysis(displayStart, displayStart + line.Content.Length,
    line.Content, TextShaping.ResolveParagraph(line.Content, int32(base.Direction)),
    base.FontFamily, base.FontSize, base.FontWeight, base.FontStyle == FontStyle.Italic,
    base.LetterSpacing, base.Direction, base.Language)
  using let sp = ShapedParagraph.Build(temp, base, PassiveTextPresentations.Read(n) ?? []TextStyleRange{}, n)
  let _ = sp.MaterializeRichLine(n, 0, line.Content.Length, base, out var br)
  return br
}

private func disposeRichLine(line TextRichLine) { for r in line.Runs { r.Shape?.Dispose() } }

private func ellipsizeRichLine(n Node, line TextLine, displayStart int32, maxWidth float32) TextLine {
  let dir = if let s = line.Shape { s.RightToLeft ? 2 : 1 }
    else if line.RightToLeft { 2 } else { TextShaping.BaseDirection(line.Content, int32(n.Direction)) }
  let content = TextEllipsizePrefix(line.Content, maxWidth, cand -> {
    let r = makeRichLine(n, TextLine{ Content: cand, RightToLeft: dir == 2 }, displayStart)
    let w = r.Width
    disposeRichLine(r)
    return w
  }, out _)
  line.Shape?.Dispose()
  return makeLine(content, nil, line.Width, Single.PositiveInfinity, displayStart,
    line.DisplayEnd, displayStart + content.Length - 1, dir == 2)
}

internal func rootFontSize(n Node) float32 {
  var root = n
  while let parent = root.Parent { root = parent }
  return root.FontSize.Px * n.TextScaleFactor
}

private func estimateLayoutBytes(layout TextLayout) int64 {
  var total = 256L + int64(layout.Content.Length) * 2L + int64(layout.Lines.Count) * 96L
  for line in layout.Lines {
    total += int64(line.Content.Length) * 2L + (line.Shape != nil ? shapedBytes(line.Shape!!) : 0L)
  }
  if let rich = layout.Rich {
    for rl in rich.Lines {
      total += 64L + int64(rl.Runs.Count) * 80L
      for r in rl.Runs { if let rs = r.Shape { total += shapedBytes(rs) } }
    }
  }
  return total
}

private func shapedBytes(s ShapedText) int64 {
  var t = 64L + int64(s.Runs.Count) * 96L
  for r in s.Runs { t += int64(r.Glyphs.Length) * 16L }
  return t
}

internal func inlineLength(e StyleEntry, em float32, rem float32) float32 -> switch LengthUnit(int32(e.B)) {
  case LengthUnit.Em: e.A * em
  case LengthUnit.Rem: e.A * rem
  case LengthUnit.Px, LengthUnit.Unset: e.A
  case _: throw ArgumentException("Inline text styles take lengths in pixels, em and rem", "style")
}

internal class TextLayouts {
  shared {
    internal const MaxSharedLayoutBytes int64 = 32L * 1024L * 1024L
    internal let sharedLayouts Dictionary[string, List[LinkedListNode[TextLayout]]] =
      Dictionary[string, List[LinkedListNode[TextLayout]]](StringComparer.Ordinal)
    internal let sharedLru LinkedList[TextLayout] = LinkedList[TextLayout]()
    internal let sharedLock Lock = Lock()
    internal var sharedBytes int64
    internal var sharedHits int64
    internal var sharedMisses int64
    internal var sharedEvictions int64
    private let defaultScratch Node = Node{ Kind: NodeKind.Text, TextWrap: TextWrap.Wrap, Color: Color.Black }

    internal func CacheStats() TextCacheStats {
      sharedLock.Enter()
      try { return TextCacheStats(sharedBytes, sharedLru.Count, sharedHits, sharedMisses, sharedEvictions) }
      finally { sharedLock.Exit() }
    }

    internal func TrimSharedCache(maxBytes int64 = 0L) {
      let target = Math.Max(0L, maxBytes)
      var displaced List[TextLayout]?
      sharedLock.Enter()
      try {
        while sharedBytes > target {
          guard let tail = sharedLru.Last else { break }
          sharedLru.RemoveLast()
          let ret = tail.Value
          if sharedLayouts.TryGetValue(ret.Content, out var b) {
            b.Remove(tail)
            if b.Count == 0 { sharedLayouts.Remove(ret.Content) }
          }
          sharedBytes -= ret.EstimatedBytes
          sharedEvictions++
          (displaced ??= List[TextLayout]()).Add(ret)
        }
      } finally { sharedLock.Exit() }
      if let retired = displaced { for item in retired { dispose(item) } }
    }

    internal func For(n Node, requestedWidth float32, measuring bool = false) TextLayout {
      let maxWidth = if n.TextWrap == TextWrap.NoWrap && n.TextTrimming == TextTrimming.None { -1.0F }
        else if !measuring && n.RetainedLayoutTransition != nil { BoxGeometry.ContentWidth(n, true) }
        else { requestedWidth }
      let (ranges, sig) = (PassiveTextPresentations.Read(n), PassiveTextPresentations.Signature(n))
      let rootSize = ranges != nil ? rootFontSize(n) : 0.0F
      if let hit = findNodeCached(n, maxWidth, ranges, sig, rootSize, true) { return hit }
      let layout = sharedLayout(n, maxWidth, ranges, sig, rootSize)
      if let prev = n.TextLayout && n.TextLayoutCache == nil {
        if let prior = n.PriorTextLayout {
          let c = List[TextLayout](4)
          c.Add(prior)
          c.Add(prev)
          n.TextLayoutCache = c
          n.PriorTextLayout = nil
        } else { n.PriorTextLayout = prev }
      }
      if let cache = n.TextLayoutCache {
        if cache.Count == 4 {
          dispose(cache[0])
          cache.RemoveAt(0)
        }
        cache.Add(layout)
      }
      n.TextLayout = layout
      return layout
    }

    internal func CurrentForGeometry(n Node) TextLayout? {
      let ranges = PassiveTextPresentations.Read(n)
      return findNodeCached(n, BoxGeometry.ContentWidth(n, true), ranges,
        PassiveTextPresentations.Signature(n), ranges != nil ? rootFontSize(n) : 0.0F, false)
    }

    internal func Invalidate(n Node, retainContentCache bool = false) {
      if !retainContentCache { disposeCached(n) }
      FlexLayoutEngine.Invalidate(n)
    }

    internal func RefreshRich(n Node) {
      let had = n.TextLayout != nil
      let w = n.TextLayout?.MaxWidth ?? BoxGeometry.ContentWidth(n, true)
      disposeCached(n)
      if had { let _ = For(n, w) }
    }

    internal func Dispose(n Node) {
      disposeCached(n)
      TextAnalyses.Remove(n)
      PassiveTextPresentations.Remove(n)
      if let es = n.EntryShape {
        es.Shape?.Dispose()
        es.PlaceholderShape?.Dispose()
        n.EntryShape = nil
      }
    }

    internal func disposeCached(n Node) {
      if let cache = n.TextLayoutCache { for item in cache { dispose(item) } }
      else if let cached = n.TextLayout { dispose(cached) }
      if let prior = n.PriorTextLayout { dispose(prior) }
      n.TextLayout = nil
      n.PriorTextLayout = nil
      n.TextLayoutCache = nil
    }

    internal func dispose(layout TextLayout) {
      if Interlocked.Decrement(ref layout.References) != 0 { return }
      for line in layout.Lines { line.Shape?.Dispose() }
      if let rich = layout.Rich { for line in rich.Lines { disposeRichLine(line) } }
    }

    internal func lineOffset(n Node, line TextLine, contentWidth float32) float32 ->
      lineOffset(n, line.DisplayWidth, line.RightToLeft, contentWidth)

    internal func lineOffset(n Node, displayWidth float32, rtl bool, contentWidth float32) float32 {
      let free = contentWidth - displayWidth
      if free <= 0.0F { return 0.0F }
      return switch n.TextAlign {
        case TextAlign.Center: free * 0.5F
        case TextAlign.Right: free
        case TextAlign.Start: rtl ? free : 0.0F
        case TextAlign.End: rtl ? 0.0F : free
        default: 0.0F
      }
    }

    internal func build(n Node, maxWidth float32, richRanges []?TextStyleRange = nil,
      richSig uint64 = 0uL, rootSize float32 = 0.0F) TextLayout {
      let (analysis, baseStyle) = (TextAnalyses.For(n), TextResolvedStyles.Base(n))
      let ranges = richRanges ?? PassiveTextPresentations.Read(n)
      let hasRich = ranges != nil
      let res = TextLayout{
        Key: makeLayoutKey(n), MaxWidth: maxWidth,
        RichKey: hasRich ? makeRichKey(n, richSig, rootSize) : TextRichKey{},
        RichRanges: ranges, RichBaseShadows: hasRich ? n.TextShadows : nil,
        Rich: hasRich ? TextRichLayout() : nil,
      }
      var (iMin, iMax, splitMin) = (0.0F, Single.PositiveInfinity, -1.0F)
      let wrapped = List[ParagraphWrappedLine]()
      for i in 0 ... analysis.ParagraphCount {
        let p = analysis.Paragraph(i)
        if n.TextMaxLines > 0 && res.Lines.Count >= n.TextMaxLines {
          res.Clamped = true
          break
        }
        using let sp = ShapedParagraph.Build(p, baseStyle, ranges, n)
        if p.Text == "" { res.Lines.Add(materializeLine(n, res, sp, 0, 0, baseStyle)) }
        else if n.TextWrap == TextWrap.NoWrap {
          let line = buildNoWrapLine(n, sp, baseStyle, ranges, maxWidth, out var wLim,
            out var nwMin, out var nwRich)
          if let rich = res.Rich { rich.Lines.Add(nwRich!!) }
          res.Lines.Add(line)
          let first = res.Lines.Count == 1
          res.MinWidth = first ? nwMin : MathF.Max(res.MinWidth, nwMin)
          res.WidthLimit = first ? wLim : MathF.Min(res.WidthLimit, wLim)
          iMin = first ? nwMin : MathF.Max(iMin, nwMin)
          iMax = first ? wLim : MathF.Min(iMax, wLim)
        } else {
          sp.WrapLines(maxWidth, wrapped, out var pMin, out var pMax)
          iMin = MathF.Max(iMin, pMin)
          iMax = MathF.Min(iMax, pMax)
          for wIdx in 0 ... wrapped.Count {
            let sl = wrapped[wIdx]
            let line = materializeLine(n, res, sp, sl.Start, sl.End, baseStyle)
            res.Lines.Add(line)
            if !line.EndsWithBreak && wIdx + 1 < wrapped.Count {
              splitMin = MathF.Max(splitMin, sp.ComputeMinContentWidth())
            }
            if n.TextMaxLines > 0 && res.Lines.Count >= n.TextMaxLines && wIdx + 1 < wrapped.Count {
              res.Clamped = true
              break
            }
          }
        }
        if res.Clamped || (i + 1 < analysis.ParagraphCount
          && n.TextMaxLines > 0 && res.Lines.Count >= n.TextMaxLines) {
          res.Clamped = true
          break
        }
      }
      if res.Clamped && n.TextTrimming == TextTrimming.Ellipsis && res.Lines.Count > 0 {
        let last = res.Lines.Count - 1
        let prior = res.Lines[last]
        let elided = ellipsizeClampedLine(n, prior, maxWidth, prior.DisplayStart)
        res.Lines[last] = elided
        if let retained = res.Rich && elided.Content != prior.Content {
          let pr = retained.Lines[last]
          disposeRichLine(pr)
          retained.Lines[last] = makeRichLine(n, elided, pr.DisplayStart)
          elided.Width = retained.Lines[last].Width
        }
        iMin = maxWidth
        iMax = maxWidth < 0.0F ? Single.PositiveInfinity : MathF.BitIncrement(maxWidth)
      }
      res.CacheMinWidth = iMin
      res.CacheMaxWidth = MathF.Max(iMin, iMax)
      if splitMin >= 0.0F { res.MinWidth = splitMin }
      for i in 0 ... res.Lines.Count { res.Width = MathF.Max(res.Width, lineWidth(res, i)) }
      if let retained = res.Rich {
        for line in retained.Lines { res.Height += line.Height }
        if retained.Lines.Count > 0 {
          res.Ascent = retained.Lines[0].Ascent
          res.Descent = retained.Lines[0].Descent
        }
      } else if res.Lines.Count > 0 {
        res.Ascent = res.Lines[0].Shape?.Ascent ?? 0.0F
        res.Descent = res.Lines[0].Shape?.Descent ?? 0.0F
        res.Height = float32(res.Lines.Count) * resolvedLineHeight(n)
      }
      res.EstimatedBytes = estimateLayoutBytes(res)
      return res
    }

    internal func ComputeLazyMinWidth(layout TextLayout) float32 {
      var (maxW, curW, prevEnd, prevBreak) = (0.0F, 0.0F, -1, true)
      let spacing = layout.LetterSpacing
      for i in 0 ... layout.Lines.Count {
        let line = layout.Lines[i]
        let text = line.Content
        let samePara = i > 0 && line.DisplayStart == prevEnd
        if !samePara || prevBreak {
          maxW = MathF.Max(maxW, curW)
          curW = 0.0F
        }
        let len = text.Length
        if len > 0 {
          let breakFlags = [len + 1]uint8
          LineBreakOpportunities.FillFlags(text, breakFlags, uint8(1))
          let runWidths = [len + 1]float32
          if let s = line.Shape { accumulateWidths(s, 0, runWidths) }
          else if let rich = layout.Rich {
            for pr in rich.Lines[i].Runs {
              if let rs = pr.Shape { accumulateWidths(rs, pr.DisplayStart - line.DisplayStart, runWidths) }
            }
          }
          let owner = TextShaping.AnalysisScratch()
          let scratch = owner.Rent(len)
          try {
            let gs = UnicodeGraphemes.Starts(
              text, scratch.BeginGraphemeScalars(len), scratch.BeginGlyphStarts(len))
            var ws int32 = 0
            for gi in 1 ... gs.Count + 1 {
              let idx = gi < gs.Count ? gs[gi] : len
              let isEnd = idx == len
              let canBreak = isEnd ? line.EndsWithBreak : (breakFlags[idx] & uint8(1)) != uint8(0)
              if !canBreak && !isEnd { continue }
              let trimmed = text[idx - 1] == 9 || text[idx - 1] == 32
              let end = trimmed ? gs[gi - 1] : idx
              if end > ws {
                var segW = 0.0F
                for u in ws ... end { segW += runWidths[u] }
                segW = MathF.Max(0.0F, trimmed && spacing != 0.0F ? segW - spacing : segW)
                curW = !samePara || ws > 0 || prevBreak ? segW : curW + segW
                maxW = MathF.Max(maxW, curW)
              }
              if canBreak && !isEnd { curW = 0.0F }
              ws = idx
            }
          } finally { owner.Return(scratch) }
        }
        prevEnd = line.DisplayEnd
        prevBreak = len == 0 || line.EndsWithBreak
      }
      return MathF.Max(maxW, curW)
    }

    internal func shape(n Node, p TextParagraphAnalysis, start int32, end int32) TextLine {
      let s = TextAnalyses.ShapeLine(p, start, end)
      return makeLine(p.Text.Substring(start, end - start), s, s.Width, Single.PositiveInfinity,
        p.Start + start, p.Start + end, p.Start + end, s.RightToLeft)
    }

    internal func shapeNoWrap(n Node, p TextParagraphAnalysis, maxWidth float32) TextLine {
      let (baseStyle, ranges) = (TextResolvedStyles.Base(n), PassiveTextPresentations.Read(n))
      using let sp = ShapedParagraph.Build(p, baseStyle, ranges, n)
      let line = buildNoWrapLine(n, sp, baseStyle, ranges, maxWidth, out _, out _, out var rich)
      if let r = rich { disposeRichLine(r) }
      return line
    }

    internal func lineWidth(layout TextLayout, index int32) float32 ->
      layout.Rich != nil ? layout.Rich!!.Lines[index].Width : layout.Lines[index].Width

    internal func ellipsizeClampedLine(n Node, line TextLine, maxWidth float32,
      displayStart int32 = 0) TextLine {
      if line.Content.Length > 0 && line.Content[line.Content.Length - 1] == 8230 { return line }
      if PassiveTextPresentations.Read(n) != nil { return ellipsizeRichLine(n, line, displayStart, maxWidth) }
      let dir = if let s = line.Shape { s.RightToLeft ? 2 : 1 }
        else { TextShaping.BaseDirection(line.Content, int32(n.Direction)) }
      let s = ellipsizePlain(n, line.Content, dir, maxWidth, line.Shape, out _, out var d)
      return makeLine(d, s, MathF.Max(s.Width, line.Width), Single.PositiveInfinity, displayStart,
        line.DisplayEnd, d == line.Content ? line.DisplayEnd : displayStart + d.Length - 1, s.RightToLeft)
    }

    private func sameLayoutKey(in k TextLayoutKey, n Node) bool ->
      k.FontGen == FontRegistry.Generation
        && k.MaxLines == n.TextMaxLines
        && k.Policy == textPolicy(n)
        && k.LineHeight == n.LineHeight
        && k.Font.Size == fontSize(n)
        && k.Font.Weight == n.FontWeight
        && k.Font.Italic == (n.FontStyle == FontStyle.Italic)
        && k.Font.Spacing == letterSpacing(n)
        && k.Font.Dir == n.Direction
        && k.Font.Family == n.FontFamily
        && k.Font.Lang == n.Language
        && k.Content == n.Content

    private func sameRichKey(in k TextRichKey, n Node, sig uint64, rootSize float32) bool ->
      k.Signature == sig
        && k.RootFontSize == rootSize
        && k.BaseDecoration == n.TextDecoration
        && k.BaseStrokeWidth == n.TextStrokeWidth.PxValue
        && k.BaseColor.ContentEquals(n.Color)
        && k.BaseStrokeColor.ContentEquals(n.TextStrokeColor)

    internal func matches(layout TextLayout, n Node, maxWidth float32,
      richRanges []?TextStyleRange = nil, richSig uint64 = 0uL, rootSize float32 = 0.0F) bool {
      if !sameLayoutKey(in layout.Key, n) { return false }
      let activeRanges = richRanges ?? PassiveTextPresentations.Read(n)
      if (activeRanges == nil) != (layout.Rich == nil) { return false }
      if let active = activeRanges {
        let sig = richSig != 0uL ? richSig : PassiveTextPresentations.Signature(n)
        let rSize = rootSize > 0.0F ? rootSize : rootFontSize(n)
        if !sameRichKey(in layout.RichKey, n, sig, rSize)
          || !sameBoxShadows(layout.RichBaseShadows, n.TextShadows)
          || !PassiveTextPresentations.SameDisplayRanges(layout.RichRanges, active) { return false }
      }
      if layout.MaxWidth == maxWidth { return true }
      if n.TextWrap == TextWrap.NoWrap {
        if n.TextTrimming == TextTrimming.None { return true }
        if n.TextTrimming == TextTrimming.Fade {
          return maxWidth < 0.0F ? layout.MinWidth >= layout.Width
            : layout.MinWidth == MathF.Min(layout.Width, maxWidth)
        }
        return !layout.Clamped && layout.Rich == nil
          && maxWidth >= layout.MinWidth && maxWidth < layout.WidthLimit
      }
      return maxWidth < 0.0F ? (!layout.Clamped && layout.CacheMaxWidth == Single.PositiveInfinity)
        : (maxWidth >= layout.CacheMinWidth && maxWidth < layout.CacheMaxWidth)
    }

    internal func textPolicy(n Node) int32 -> int32(n.FontStyle) | (int32(n.TextWrap) << 2)
      | (int32(n.TextTrimming) << 3) | (int32(n.TextTransform) << 5) | (int32(n.Direction) << 8)

    internal func transformText(content string, transform TextTransform) string -> switch transform {
      case TextTransform.Uppercase: content.ToUpperInvariant()
      case TextTransform.Lowercase: content.ToLowerInvariant()
      default: content
    }

    internal func fontSize(n Node) float32 -> n.FontSize.Px * n.TextScaleFactor
    internal func letterSpacing(n Node) float32 -> n.LetterSpacing.Px
    internal func resolvedLineHeight(n Node) float32 -> fontSize(n) * float32(n.LineHeight)

    internal func PopulateScratchNode(target Node, text string, style Style?,
      baseNode Node?, wrapByDefault bool) {
      let src = baseNode ?? defaultScratch
      target.Kind = NodeKind.Text
      target.Content = text
      target.FontFamily = src.FontFamily
      target.Language = src.Language
      target.FontSize = src.FontSize
      target.FontWeight = src.FontWeight
      target.FontStyle = src.FontStyle
      target.LetterSpacing = src.LetterSpacing
      target.LineHeight = src.LineHeight
      target.TextTransform = src.TextTransform
      target.Direction = src.Direction
      target.TextAlign = src.TextAlign
      target.TextWrap = wrapByDefault ? src.TextWrap : TextWrap.NoWrap
      target.TextTrimming = src.TextTrimming
      target.TextMaxLines = src.TextMaxLines
      target.Color = src.Color
      target.TextDecoration = src.TextDecoration
      target.TextStrokeWidth = src.TextStrokeWidth
      target.TextStrokeColor = src.TextStrokeColor
      target.TextShadows = src.TextShadows
      target.TextScaleFactor = src.TextScaleFactor
      target.LogicalLayout = baseNode != nil ? src.LogicalLayout : LayoutResult{}
      var (em, rem) = (baseNode != nil && src.FontSize.Px > 0.0F ? src.FontSize.Px : 16.0F, 16.0F)
      if let owner = baseNode {
        let r = rootFontSize(owner) / (owner.TextScaleFactor > 0.0F ? owner.TextScaleFactor : 1.0F)
        if r > 0.0F { rem = r }
      }
      guard let s = style, let values = s.Entries() else { return }
      var cur = values.Cursor()
      while cur.MoveNext() {
        let e = cur.Current
        switch e.Field {
          case StyleField.FontFamily { target.FontFamily = entryText(e) ?? "" }
          case StyleField.Language { target.Language = entryText(e) ?? "" }
          case StyleField.FontSize {
            let v = inlineLength(e, em, rem)
            target.FontSize = Length.Px(float64(v))
            if v > 0.0F { em = v }
          }
          case StyleField.FontWeight { target.FontWeight = int32(e.A) }
          case StyleField.FontStyle { target.FontStyle = FontStyle(int32(e.A)) }
          case StyleField.LineHeight { target.LineHeight = float64(e.A) }
          case StyleField.TextTransform { target.TextTransform = TextTransform(int32(e.A)) }
          case StyleField.Direction { target.Direction = Direction(int32(e.A)) }
          case StyleField.TextAlign { target.TextAlign = TextAlign(int32(e.A)) }
          case StyleField.TextWrap { target.TextWrap = TextWrap(int32(e.A)) }
          case StyleField.TextTrimming { target.TextTrimming = TextTrimming(int32(e.A)) }
          case StyleField.TextMaxLines { target.TextMaxLines = int32(e.A) }
          case StyleField.Color { if e.A >= 0.0F { target.Color = Color.FromNormalized(e.A, e.B, e.C, e.D) } }
          case StyleField.TextDecoration { target.TextDecoration = TextDecoration(int32(e.A)) }
          case StyleField.TextStrokeColor {
            if e.A >= 0.0F { target.TextStrokeColor = Color.FromNormalized(e.A, e.B, e.C, e.D) }
          }
          case StyleField.TextShadows { target.TextShadows = entryShadows(e) }
          case _ { }
        }
      }
      if !values.FieldMask.Has(StyleField.LetterSpacing) && !values.FieldMask.Has(StyleField.TextStrokeWidth) { return }
      em *= target.TextScaleFactor
      rem *= target.TextScaleFactor
      cur = values.Cursor()
      while cur.MoveNext() {
        let e = cur.Current
        if e.Field == StyleField.LetterSpacing { target.LetterSpacing = Length.Px(float64(inlineLength(e, em, rem))) }
        else if e.Field == StyleField.TextStrokeWidth { target.TextStrokeWidth = Length.Px(float64(inlineLength(e, em, rem))) }
      }
    }

    internal func MeasureStandalone(text string, style Style? = nil, maxWidth float64? = nil,
      baseNode Node? = nil, reusable Node? = nil) LayoutSize {
      ArgumentNullException.ThrowIfNull(text)
      if let mw = maxWidth && (!Double.IsFinite(mw) || mw < 0.0) {
        throw ArgumentOutOfRangeException("maxWidth")
      }
      let scratch = reusable ?? Node{ Kind: NodeKind.Text }
      PopulateScratchNode(scratch, text, style, baseNode, maxWidth != nil)
      let prevFonts = FontRegistry.EnterLive()
      var (width, height) = (0.0F, 0.0F)
      try {
        let layout = For(scratch, maxWidth != nil ? float32(maxWidth) : -1.0F, measuring: true)
        for line in layout.Lines { width = MathF.Max(width, line.DisplayWidth) }
        height = float32(layout.Lines.Count) * resolvedLineHeight(scratch)
        if reusable == nil { Dispose(scratch) }
      } finally { FontRegistry.ExitFrame(prevFonts) }
      let scale = baseNode != nil ? TransformGeometry.PixelDensity(baseNode) : 1.0F
      return LayoutSize(float64(float32(FlexLayoutEngine.PixelRound(width, scale, ceil: true))),
        float64(float32(FlexLayoutEngine.PixelRound(height, scale, ceil: true))))
    }
  }
}
