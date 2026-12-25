package Goo

import System
import System.Collections.Generic
import System.Globalization

internal data struct EdKey(Width float32, Fp int32, Paint int32, LineHeight float32, Ascent float32, Descent float32)
internal data struct EdSlot(Active bool, Block bool, Key string, W float32, H float32, Baseline float32?)
private data struct EdCaret(X float32, Pos TextPosition)
private data struct EdLineExtra(Line int32, Extra float32)
private data struct EdAnalysis(Content string, Fp int32, Res BidiResolution?)
internal data struct EdSeg(Local TextRange, DisplayStart int32, DisplayLength int32, CompStart int32,
  CompEnd int32, Atomic bool, Composition bool, Slot EdSlot, Style TextResolvedStyle)
internal data struct EdProj(Range TextRange, Text string, Atomic bool, Composition bool,
  CompStart int32, CompLength int32, Slot EdSlot)

private func rangesTouch(l TextRange, r TextRange) bool ->
  l.Start <= r.Start + r.Length && r.Start <= l.Start + l.Length

internal sealed class EdPara {
  internal var Source TextRange
  internal var Text string = ""
  internal var Resolution BidiResolution?
  internal var BaseStyle TextResolvedStyle?
  internal let Segments List[EdSeg] = List[EdSeg]()
}

internal sealed class EdParaLayout(paragraph EdPara, key EdKey) {
  internal let Paragraph EdPara = paragraph
  internal prop Source TextRange { get -> Paragraph.Source }
  internal let Key EdKey = key
  internal var Width float32
  internal var Height float32
  internal let Lines List[TextEditorVisualLine] = List[TextEditorVisualLine]()
}

internal sealed class EdStyle(r TextRange, decl Style, order int32) {
  internal let Range TextRange = r
  internal let Declaration Style = decl
  internal let Order int32 = order
  internal var PrefixMaxEnd int32
}

internal data struct EdSlotGeom(Y float32, Key string, DisplayStart int32, DisplayLength int32,
  X float32, Width float32, NaturalWidth float32, NaturalLeft float32, Height float32,
  Block bool, Rtl bool) {
  internal prop NaturalRight float32 { get -> NaturalLeft + NaturalWidth }
  internal prop LogicalStart float32 { get -> Rtl ? X + Width : X }
  internal prop LogicalEnd float32 { get -> Rtl ? X : X + Width }
}

private sealed data class EdLayerPres(Revision int64, Styles []TextStyleRange,
  Projections []TextPresentationProjection)

private func makeLayerPres(layer TextPresentationLayer) EdLayerPres {
  let src = layer.ReadProjections()
  let projs = [src.Length]TextPresentationProjection
  for i in 0 ... src.Length {
    let p = src[i]
    let c = TextPresentationProjection(p.Key, p.Range)
    c.Update(p.Kind, p.Range, p.Text, p.Content)
    projs[i] = c
  }
  return EdLayerPres(layer.Revision, layer.ReadStyleSpans(), projs)
}

internal sealed class EdHeights {
  private let extras List[EdLineExtra] = List[EdLineExtra]()
  private var snapshot TextSnapshot?
  private var lines int32
  private var key EdKey
  internal prop Total float32 { get; private set; }

  internal func Matches(cur TextSnapshot, k EdKey) bool ->
    snapshot != nil && snapshot!!.Version == cur.Version && lines == cur.LineCount
      && key == (k with { Paint = key.Paint })

  internal func Reset(cur TextSnapshot, k EdKey) {
    extras.Clear()
    snapshot = cur
    lines = cur.LineCount
    key = k
    Total = 0.0F
  }

  private func lb(line int32) int32 -> TextLowerBound(extras.Count, i -> extras[i].Line < line)

  internal func Set(line int32, extra float32) float32 {
    let i = lb(line)
    let hit = i < extras.Count && extras[i].Line == line
    let prev = hit ? extras[i].Extra : 0.0F
    if prev == extra { return 0.0F }
    if !hit { extras.Insert(i, EdLineExtra(line, extra)) }
    else if extra == 0.0F { extras.RemoveAt(i) }
    else { extras[i] = EdLineExtra(line, extra) }
    Total += extra - prev
    return extra - prev
  }

  internal func ExtraBefore(line int32) float32 {
    var sum = 0.0F
    for e in extras {
      if e.Line >= line { break }
      sum += e.Extra
    }
    return sum
  }

  internal func LineAt(offset float32) int32 {
    let lh = key.LineHeight
    var (top, cur) = (0.0F, 0)
    for e in extras {
      let span = float32(e.Line - cur) * lh
      if offset < top + span { return Math.Min(lines - 1, cur + int32((offset - top) / lh)) }
      top += span + lh + e.Extra
      if offset < top { return e.Line }
      cur = e.Line + 1
    }
    return lines <= 0 ? 0 : Math.Min(lines - 1, cur + int32((offset - top) / lh))
  }

  internal func Apply(change TextDocumentChange, after TextSnapshot) {
    guard let before = snapshot else { return }
    if before.Version != change.BeforeVersion {
      snapshot = nil
      return
    }
    var shift = 0
    for item in change.Changes { shift += item.InsertedText.Length - item.Range.Length }
    var ci = change.Changes.Count - 1
    while ci >= 0 {
      let item = change.Changes[ci]
      shift -= item.InsertedText.Length - item.Range.Length
      let line = before.GetLineIndex(item.Range.Start)
      let removed = before.GetLineIndex(item.Range.Start + item.Range.Length) - line
      let s = item.Range.Start + shift
      let delta = after.GetLineIndex(s + item.InsertedText.Length) - after.GetLineIndex(s) - removed
      let i = lb(line + 1)
      while i < extras.Count && extras[i].Line < line + 1 + removed {
        Total -= extras[i].Extra
        extras.RemoveAt(i)
      }
      if delta != 0 {
        for j in i ... extras.Count { extras[j] = EdLineExtra(extras[j].Line + delta, extras[j].Extra) }
      }
      lines += delta
      ci--
    }
    snapshot = after
  }
}

internal sealed class TextEditorRenderState : IDisposable {
  private let node Node
  internal let Document TextDocument
  internal let Controller TextEditorController
  private var layers []TextPresentationLayer
  private let paragraphs List[EdParaLayout] = List[EdParaLayout]()
  private let heights EdHeights = EdHeights()
  private let analyses List[EdAnalysis] = List[EdAnalysis]()
  internal let layoutScratch TextEditorVisualLayout = TextEditorVisualLayout()
  internal let projScratch List[EdProj] = List[EdProj]()
  internal let styleScratch List[EdStyle] = List[EdStyle]()
  internal var stylesRev int64 = Int64.MinValue
  internal let paraProjScratch List[EdProj] = List[EdProj]()
  internal let paraStyleScratch List[EdStyle] = List[EdStyle]()
  internal let usedParaScratch List[EdParaLayout] = List[EdParaLayout]()
  private let usedParaSet HashSet[EdParaLayout] = HashSet[EdParaLayout]()
  private var placeholderText string = ""
  private var placeholderFp int32
  private var baseStyle TextResolvedStyle?
  private var baseStyleFp (int32, int32)
  private var gutterDigits int32
  private var gutterFp int32
  private var gutterWidth float32
  private var disposed bool
  private var presentedSnap TextSnapshot?
  private var presentedComp TextComposition?
  private var presentedTab int32
  private var presentedLayers []EdLayerPres
  internal var PresentationCause LayoutCause
  private prop usePresented bool {
    get -> LayoutOrigin.Baseline && LayoutOrigin.IsApplication(PresentationCause) && presentedSnap != nil
  }

  internal var ReadOnly bool
  internal var Layout TextEditorVisualLayout?
  internal var Dirty bool = true
  internal var PlaceholderShape ShapedText?
  internal var TopInset float32
  internal var ResolvingScroll bool
  internal prop ParagraphBuildCount int32 { get; private set; }
  internal prop LayerCount int32 { get -> layers.Length }
  internal prop ParagraphCacheCount int32 { get -> paragraphs.Count }
  internal prop PresentationVersion int64 { get -> usePresented ? presentedSnap!!.Version : Document.Version }
  internal prop Composition TextComposition? { get -> usePresented ? presentedComp : Controller.Composition }
  internal prop TabWidth int32 { get -> usePresented ? presentedTab : Controller.TabWidth }

  internal init(node Node, document TextDocument, controller TextEditorController,
    layers []TextPresentationLayer, readOnly bool) {
    this.node = node
    Document = document
    Controller = controller
    this.layers = layers.Length == 0 ? Array.Empty[TextPresentationLayer]() : layers.AsSpan().ToArray()
    ReadOnly = readOnly
  }

  internal func Layer(i int32) TextPresentationLayer -> layers[i]
  internal func Snapshot() TextSnapshot -> usePresented ? presentedSnap!! : Document.Snapshot()
  internal func layerRev(i int32) int64 -> usePresented ? presentedLayers[i].Revision : layers[i].Revision
  internal func layerStyles(i int32) []TextStyleRange ->
    usePresented ? presentedLayers[i].Styles : layers[i].ReadStyleSpans()
  internal func layerProjs(i int32) []TextPresentationProjection ->
    usePresented ? presentedLayers[i].Projections : layers[i].ReadProjections()
  internal func MatchesLayers(values []TextPresentationLayer) bool -> sameArray(layers, values)
  internal func CachedStyles(rev int64) List[EdStyle]? -> stylesRev == rev ? styleScratch : nil
  internal func heightsFor(snap TextSnapshot, k EdKey) EdHeights? -> heights.Matches(snap, k) ? heights : nil

  internal func trackHeights(snap TextSnapshot, k EdKey) EdHeights {
    if !heights.Matches(snap, k) { heights.Reset(snap, k) }
    return heights
  }

  internal func AcceptPresentation() {
    if !LayoutOrigin.TrackPresentation { return }
    if presentedSnap?.Version != Document.Version { presentedSnap = Document.Snapshot() }
    presentedComp = Controller.Composition
    presentedTab = Controller.TabWidth
    let rebuild = presentedLayers.Length != layers.Length
    if rebuild { presentedLayers = [layers.Length]EdLayerPres }
    for i in 0 ... layers.Length {
      if rebuild || presentedLayers[i].Revision != layers[i].Revision {
        presentedLayers[i] = makeLayerPres(layers[i])
      }
    }
    PresentationCause = LayoutCause.None
  }

  internal func BaseStyle(n Node, key EdKey) TextResolvedStyle {
    let fp = (key.Fp, key.Paint)
    if let cur = baseStyle && baseStyleFp == fp { return cur }
    let next = TextResolvedStyles.Base(n)
    baseStyle = next
    baseStyleFp = fp
    return next
  }

  internal func lineNumberWidth(n Node, lineCount int32, fp int32) float32 {
    if !n.EditorShowLineNumbers { return 0.0F }
    let digits = TextEditorLayouts.LineNumberDigits(lineCount)
    if gutterDigits == digits && gutterFp == fp { return gutterWidth }
    var widest = 0.0F
    for d in "0123456789" {
      using let s = TextAnalyses.ShapeEntry(n, String(d, digits))
      widest = MathF.Max(widest, s.Width)
    }
    gutterDigits = digits
    gutterFp = fp
    gutterWidth = widest + TextLayouts.fontSize(n)
    return gutterWidth
  }

  private func promote[T any](list List[T], pred Func[T, bool], out value T) bool {
    for i in 0 ... list.Count {
      if pred(list[i]) {
        value = list[i]
        list.RemoveAt(i)
        list.Add(value)
        return true
      }
    }
    value = default(T)
    return false
  }

  internal func Paragraph(source TextRange, key EdKey) EdParaLayout? ->
    promote(paragraphs, v -> v.Source == source && v.Key == key, out var hit) ? hit : nil

  internal func addParagraph(value EdParaLayout) {
    paragraphs.Add(value)
    ParagraphBuildCount++
  }

  internal func paragraphRes(n Node, content string, fp int32) BidiResolution? {
    if promote(analyses, v -> v.Content == content && v.Fp == fp, out var hit) { return hit.Res }
    if analyses.Count == 64 { analyses.RemoveAt(0) }
    let res = TextShaping.ResolveParagraph(content, int32(n.Direction))
    analyses.Add(EdAnalysis(content, fp, res))
    return res
  }

  private func evictAt(i int32) {
    TextEditorLayouts.disposePara(paragraphs[i])
    paragraphs.RemoveAt(i)
  }

  internal func trimParagraphs(used List[EdParaLayout]) {
    let limit = used.Count + 64
    usedParaSet.Clear()
    for v in used { usedParaSet.Add(v) }
    var i = 0
    while paragraphs.Count > limit && i < paragraphs.Count {
      if usedParaSet.Contains(paragraphs[i]) { i++ } else { evictAt(i) }
    }
  }

  internal func InvalidateParagraphs(textRange TextRange) {
    var i = paragraphs.Count - 1
    while i >= 0 {
      if rangesTouch(paragraphs[i].Source, textRange) { evictAt(i) }
      i--
    }
  }

  internal func ClearParagraphs() {
    for p in paragraphs { TextEditorLayouts.disposePara(p) }
    paragraphs.Clear()
  }

  internal func Placeholder(n Node) ShapedText? {
    if n.Placeholder == "" { return nil }
    let fp = HashCode.Combine(n.Placeholder, n.FontFamily, TextLayouts.fontSize(n), n.FontWeight,
      int32(n.FontStyle), n.LetterSpacing.Px, int32(n.Direction), n.Language)
    if PlaceholderShape == nil || placeholderText != n.Placeholder || placeholderFp != fp {
      PlaceholderShape?.Dispose()
      PlaceholderShape = TextAnalyses.ShapeEntry(n, n.Placeholder)
      placeholderText = n.Placeholder
      placeholderFp = fp
    }
    return PlaceholderShape
  }

  internal func slotSize(key string, width float32, out w float32, out h float32, out bl float32?) {
    for child in node.Children {
      if child.EditorSlotKey != key { continue }
      let engine = FlexLayoutEngine.Shared
      var req = engine.RootRequest(child.EditorSlotBlock ? width : Single.NaN,
        Single.NaN, CustomLayouts.Density, node.Direction)
      req.Baseline = true
      let sz = engine.MeasureSubtree(child, req)
      w = sz.Width
      h = sz.Height
      bl = sz.TextBaseline ? sz.Baseline : nil
      return
    }
    w = 0.0F
    h = 0.0F
    bl = nil
  }

  internal func Apply(nextLayers []TextPresentationLayer, readOnly bool) {
    if !sameArray(layers, nextLayers) {
      layers = nextLayers.Length == 0 ? Array.Empty[TextPresentationLayer]() : nextLayers.AsSpan().ToArray()
      stylesRev = Int64.MinValue
      ClearParagraphs()
      Invalidate(true)
    }
    ReadOnly = readOnly
  }

  public func Dispose() {
    if disposed { return }
    disposed = true
    ClearParagraphs()
    analyses.Clear()
    PlaceholderShape?.Dispose()
    PlaceholderShape = nil
    Layout = nil
  }

  internal func DocumentChanged(change TextDocumentChange) {
    var i = paragraphs.Count - 1
    while i >= 0 {
      let p = paragraphs[i]
      var hit = false
      for c in change.Changes { if rangesTouch(p.Source, c.Range) { hit = true } }
      if hit { evictAt(i) } else { p.Paragraph.Source = rebaseTextRange(p.Source, change.Changes) }
      i--
    }
    let total = heights.Total
    heights.Apply(change, Document.Snapshot())
    if !retainLayoutAfter(change, total) { Invalidate(true) }
  }

  private func retainLayoutAfter(change TextDocumentChange, total float32) bool {
    guard let layout = Layout else { return false }
    if Dirty || layout.HeightConstraint < 0.0F || layout.Lines.Count == 0 { return false }
    var sourceEnd = 0
    for line in layout.Lines { sourceEnd = Math.Max(sourceEnd, line.SourceEnd) }
    let lc = Document.LineCount
    let lastStart = Document.GetLineRange(lc - 1).Start
    var shift = 0
    for item in change.Changes {
      if item.Range.Start <= sourceEnd
        || item.Range.Start + shift + item.InsertedText.Length >= lastStart { return false }
      shift += item.InsertedText.Length - item.Range.Length
    }
    if node.EditorShowLineNumbers && TextEditorLayouts.LineNumberDigits(lc)
      != TextEditorLayouts.LineNumberDigits(layout.DocumentLineCount) { return false }
    guard let tracked = heightsFor(Document.Snapshot(), layout.Key) else { return false }
    layout.ContentHeight += float32(lc - layout.DocumentLineCount) * layout.LineHeight + tracked.Total - total
    layout.DocumentLineCount = lc
    layout.Version = change.AfterVersion
    return true
  }

  internal func Invalidate(intrinsic bool) {
    node.BumpScenePaintVersion()
    Dirty = true
    Layout = nil
    if intrinsic && !(node.Width.HasMagnitude && node.Height.HasMagnitude) { FlexLayoutEngine.Invalidate(node) }
  }
}

internal class TextEditorVisualLine {
  internal var selectionRects List[float32]?
  internal var Paragraph EdPara
  internal var DisplayStart int32
  internal var DisplayLength int32
  internal var LocalStart int32
  internal var LocalEnd int32
  internal var Top float32
  internal var RelativeTop float32
  internal var Height float32
  internal var Ascent float32
  internal var Descent float32
  internal var Shape ShapedText?
  internal let Runs List[TextPaintRun] = List[TextPaintRun]()
  internal let Slots List[EdSlotGeom] = List[EdSlotGeom]()
  internal var LineNumber int32
  internal var LineNumberShape ShapedText?
  internal var StyleWidthCorrection float32

  internal prop SourceStart int32 { get -> Paragraph.Source.Start + LocalStart }
  internal prop SourceEnd int32 { get -> Paragraph.Source.Start + LocalEnd }
  internal prop Width float32 {
    get {
      var w = (Shape?.Width ?? 0.0F) + StyleWidthCorrection
      for s in Slots { w += s.Width - s.NaturalWidth }
      return w
    }
  }
}

internal class TextEditorVisualLayout {
  internal var Version int64
  internal var DocumentLineCount int32
  internal var GutterWidth float32
  internal var ViewportWidth float32
  internal var TextWidth float32
  internal var LayerRevision int64
  internal var Width float32
  internal var ConstraintWidth float32
  internal var HeightConstraint float32
  internal var Height float32
  internal var ContentHeight float32
  internal var AnchorShift float32
  internal var Key EdKey
  internal let Lines List[TextEditorVisualLine] = List[TextEditorVisualLine]()

  internal prop ParagraphWidth float32 { get -> Key.Width }
  internal prop LineHeight float32 { get -> Key.LineHeight }
  internal prop Ascent float32 { get -> Key.Ascent }
  internal prop Descent float32 { get -> Key.Descent }
  internal prop ContentWidth float32 { get -> Width }
}

private func sortBy[T any](vals List[T], key Func[T, float64]) {
  for var i = 1; i < vals.Count; i++ {
    let (v, vk) = (vals[i], key(vals[i]))
    var k = i
    while k > 0 && key(vals[k - 1]) > vk {
      vals[k] = vals[k - 1]
      k--
    }
    vals[k] = v
  }
}

private func edLayoutOf(n Node) TextEditorVisualLayout ->
  TextEditorLayouts.For(n, BoxGeometry.ContentWidth(n), BoxGeometry.ContentHeight(n))

private func edViewWidth(n Node, w float32) float32 ->
  w < 0.0F ? w : MathF.Max(0.0F, w - verticalScrollbarGutter(n))

private func glyphOverflow(l TextEditorVisualLine) float32 ->
  MathF.Max(0.0F, (l.Descent - l.Ascent - l.Height) * 0.5F)

private func buildEdLayout(n Node, state TextEditorRenderState, snap TextSnapshot,
  width float32, height float32, rev int64, fp int32) TextEditorVisualLayout {
  let m = TextShaping.Metrics(n.FontFamily, TextLayouts.fontSize(n), int32(n.FontWeight),
    n.FontStyle == FontStyle.Italic)
  let rawLh = TextLayouts.resolvedLineHeight(n)
  let lh = rawLh > 0.0F ? rawLh : (m.Descent - m.Ascent > 0.0F ? m.Descent - m.Ascent : 1.0F)
  let res = state.layoutScratch
  res.Lines.Clear()
  res.Version = snap.Version
  res.DocumentLineCount = snap.LineCount
  res.GutterWidth = state.lineNumberWidth(n, snap.LineCount, fp)
  res.ViewportWidth = edViewWidth(n, width)
  res.TextWidth = width < 0.0F ? width : MathF.Max(0.0F, res.ViewportWidth - res.GutterWidth)
  let pw = width < 0.0F || n.TextWrap == TextWrap.NoWrap
    ? res.TextWidth : MathF.Max(0.0F, res.TextWidth - 1.5F)
  let key = EdKey(pw, fp, paintFingerprint(n), lh, m.Ascent, m.Descent)
  res.Key = key
  res.LayerRevision = rev
  res.ConstraintWidth = width
  res.HeightConstraint = height
  let (projs, styles) = (editorProjections(state, pw), editorStyles(state, rev))
  let used = state.usedParaScratch
  used.Clear()
  var bottomInset = 0.0F
  state.TopInset = 0.0F
  if snap.LineCount > 0 {
    let first = cachedParagraph(n, state, snap, 0, projs, styles, key)
    let last = cachedParagraph(n, state, snap, snap.LineCount - 1, projs, styles, key)
    used.Add(first)
    used.Add(last)
    state.TopInset = glyphOverflow(first.Lines[0])
    bottomInset = glyphOverflow(last.Lines[last.Lines.Count - 1])
  }
  let bounded = height >= 0.0F
  let heights = bounded && width == BoxGeometry.ContentWidth(n, true) ? state.trackHeights(snap, key) : nil
  let scrollLine = bounded ? lineAtY(state, snap, TextEditorLayouts.ScrollPoint(n).Y, key) : 0
  let over = n.EditorOverscanLines
  let firstLine = bounded ? Math.Max(0, scrollLine - over) : 0
  let lastLine = bounded
    ? Math.Min(snap.LineCount, firstLine + int32(height / lh) + 1 + over * 2) : snap.LineCount
  var (anchorShift, anchored) = (0.0F, false)
  if let tr = heights && used.Count == 2 {
    let s0 = tr.Set(0, used[0].Height - lh)
    if scrollLine > 0 { anchorShift += s0 }
    let _ = tr.Set(snap.LineCount - 1, used[1].Height - lh)
  }
  var (top, widest) = (yForLine(state, snap, firstLine, key), 0.0F)
  for li in firstLine ... lastLine {
    let pc = cachedParagraph(n, state, snap, li, projs, styles, key)
    used.Add(pc)
    if let tr = heights {
      let delta = tr.Set(li, pc.Height - lh)
      if !anchored {
        anchored = li >= scrollLine && delta == 0.0F
        anchorShift += delta
      }
    }
    if n.EditorShowLineNumbers && pc.Lines.Count > 0 {
      let fl = pc.Lines[0]
      if fl.LineNumber != li + 1 || fl.LineNumberShape == nil {
        fl.LineNumberShape?.Dispose()
        fl.LineNumber = li + 1
        fl.LineNumberShape = TextAnalyses.ShapeEntry(n, (li + 1).ToString(CultureInfo.InvariantCulture))
      }
    }
    for v in pc.Lines {
      v.Top = top + v.RelativeTop
      res.Lines.Add(v)
    }
    top += pc.Height
    widest = MathF.Max(widest, pc.Width)
  }
  if res.Lines.Count == 0 {
    let _ = appendVisualLine(res.Lines, key, EdPara{ BaseStyle: state.BaseStyle(n, key) }, 0, 0, 0.0F)
    top = lh
  }
  res.Width = widest + res.GutterWidth
  res.Height = bounded ? MathF.Max(height, lh) : top + bottomInset
  res.ContentHeight = if !bounded { res.Height }
    else if let tr = heights { state.TopInset + float32(snap.LineCount) * lh + tr.Total + bottomInset }
    else {
      top + bottomInset + yForLine(state, snap, snap.LineCount, key) - yForLine(state, snap, lastLine, key)
    }
  res.AnchorShift = anchored ? anchorShift : 0.0F
  if bounded && !state.ResolvingScroll { state.trimParagraphs(used) }
  return res
}

private func cachedParagraph(n Node, state TextEditorRenderState, snap TextSnapshot,
  lineIdx int32, projs List[EdProj], styles List[EdStyle], key EdKey) EdParaLayout {
  let source = snap.GetLineRange(lineIdx)
  if let cached = state.Paragraph(source, key) { return cached }
  state.paraProjScratch.Clear()
  state.paraStyleScratch.Clear()
  filterProjections(projs, source, state.paraProjScratch)
  filterStyles(styles, source, state.paraStyleScratch)
  let p = resolveParagraph(snap, lineIdx, state.paraProjScratch, state.paraStyleScratch, n, state, key)
  let val = EdParaLayout(p, key)
  val.Height = appendParagraph(val.Lines, key, n, p, 0.0F)
  for line in val.Lines { val.Width = MathF.Max(val.Width, line.Width) }
  state.addParagraph(val)
  return val
}

private func lineAtY(s TextEditorRenderState, snap TextSnapshot, off float32, k EdKey) int32 ->
  off <= s.TopInset ? 0
    : (s.heightsFor(snap, k)?.LineAt(off - s.TopInset)
      ?? Math.Min(snap.LineCount - 1, int32((off - s.TopInset) / k.LineHeight)))

private func yForLine(s TextEditorRenderState, snap TextSnapshot, target int32, k EdKey) float32 ->
  s.TopInset + float32(target) * k.LineHeight + (s.heightsFor(snap, k)?.ExtraBefore(target) ?? 0.0F)

private func appendParagraph(lines List[TextEditorVisualLine], key EdKey, n Node,
  p EdPara, top float32) float32 {
  if p.Text.Length == 0 { return top + appendVisualLine(lines, key, p, 0, 0, top).Height }
  var (cursor, y) = (0, top)
  for seg in p.Segments {
    if !seg.Slot.Active || !seg.Slot.Block { continue }
    if seg.DisplayStart > cursor { y = appendInline(lines, key, n, p, cursor, seg.DisplayStart, y) }
    let end = seg.DisplayStart + seg.DisplayLength
    y += appendVisualLine(lines, key, p, seg.DisplayStart, end, y).Height
    cursor = end
  }
  return cursor < p.Text.Length ? appendInline(lines, key, n, p, cursor, p.Text.Length, y) : y
}

private func appendInline(lines List[TextEditorVisualLine], key EdKey, n Node,
  p EdPara, start int32, limit int32, top float32) float32 {
  if n.TextWrap == TextWrap.NoWrap || key.Width < 0.0F {
    return top + appendVisualLine(lines, key, p, start, limit, top).Height
  }
  let baseStyle = p.BaseStyle!!
  var overridden = false
  for seg in p.Segments {
    if seg.DisplayStart + seg.DisplayLength > start && seg.DisplayStart < limit
      && (seg.Slot.Active || seg.Style != baseStyle) { overridden = true }
  }
  using let measure = overridden ? nil : shapeLine(p, start, limit, baseStyle)
  let fast = measure != nil && !measure.HasRightToLeftRun ? measure : nil
  let (breakMap, elems) = (LineBreakOpportunities.Resolve(p.Text), UnicodeGraphemes.Starts(p.Text))
  var (cursor, y) = (start, top)
  while cursor < limit {
    let origin = fast?.CaretX(cursor - start, int32(TextAffinity.Downstream)) ?? 0.0F
    var d = TextFlowCandidate(cursor, -1, false, false)
    for i in 0 ... elems.Length {
      let end = i + 1 < elems.Length ? elems[i + 1] : p.Text.Length
      if end <= cursor { continue }
      if end > limit { break }
      let w = fast != nil
        ? MathF.Abs(fast.CaretX(end - start, int32(TextAffinity.Downstream)) - origin)
        : measureRange(p, cursor, end)
      d = TextFlow.Consider(cursor, d.Fit, d.Preferred, d.Overflowed, end, w, key.Width,
        breakMap.CanBreak(end))
      if d.Stop || d.Overflowed { break }
    }
    var end = TextFlow.Resolve(cursor, d.Fit, d.Preferred, d.Overflowed)
    if end <= cursor {
      let gi = TextLowerBound(elems.Length, i -> elems[i] <= cursor)
      end = gi < elems.Length ? elems[gi] : p.Text.Length
    }
    end = Math.Min(end, limit)
    y += appendVisualLine(lines, key, p, cursor, end, y).Height
    cursor = end
  }
  return y
}

private func appendVisualLine(lines List[TextEditorVisualLine], key EdKey, p EdPara,
  dStart int32, dEnd int32, top float32) TextEditorVisualLine {
  let baseStyle = p.BaseStyle!!
  let shape = shapeLine(p, dStart, dEnd, baseStyle)
  let s0 = mapParaOff(p, dStart, TextAffinity.Downstream, false)
  let s1 = mapParaOff(p, dEnd, TextAffinity.Upstream, false)
  let line = TextEditorVisualLine{
    Paragraph: p, DisplayStart: dStart, DisplayLength: dEnd - dStart,
    LocalStart: Math.Min(s0, s1) - p.Source.Start, LocalEnd: Math.Max(s0, s1) - p.Source.Start, Top: top, RelativeTop: top, Shape: shape,
  }
  var (vH, vA, vD) = (key.LineHeight, key.Ascent, key.Descent)
  var (slotA, slotD, special) = (0.0F, 0.0F, false)
  for seg in p.Segments {
    let segEnd = seg.DisplayStart + seg.DisplayLength
    if seg.DisplayStart >= dEnd || segEnd <= dStart { continue }
    if seg.Style != baseStyle { special = true }
    let m = TextShaping.Metrics(seg.Style.FontFamily, seg.Style.FontSize,
      int32(seg.Style.FontWeight), seg.Style.FontStyle == FontStyle.Italic)
    vA = MathF.Min(vA, m.Ascent)
    vD = MathF.Max(vD, m.Descent)
    vH = MathF.Max(vH, seg.Style.FontSize * seg.Style.LineHeight)
    if !seg.Slot.Active { continue }
    if let bl = seg.Slot.Baseline && !seg.Slot.Block {
      slotA = MathF.Min(slotA, -bl)
      slotD = MathF.Max(slotD, seg.Slot.H - bl)
      vA = MathF.Min(vA, slotA)
      vD = MathF.Max(vD, slotD)
    }
    vH = MathF.Max(vH, seg.Slot.H)
    if seg.DisplayStart >= dStart && segEnd <= dEnd {
      let ns = shape.CaretX(seg.DisplayStart - dStart, int32(TextAffinity.Downstream))
      let ne = shape.CaretX(segEnd - dStart, int32(TextAffinity.Downstream))
      let (nat, nl) = (MathF.Abs(ne - ns), MathF.Min(ns, ne))
      let w = seg.Slot.Block && key.Width > 0.0F ? key.Width : (seg.Slot.W > 0.0F ? seg.Slot.W : nat)
      line.Slots.Add(EdSlotGeom(!seg.Slot.Block && seg.Slot.Baseline != nil ? seg.Slot.Baseline : Single.NaN,
        seg.Slot.Key, seg.DisplayStart, seg.DisplayLength, nl, w, nat, nl,
        seg.Slot.H > 0.0F ? seg.Slot.H : key.LineHeight, seg.Slot.Block, ns > ne))
    }
  }
  if slotD > slotA {
    let c = vA + vD
    vH = MathF.Max(vH, MathF.Max(c - 2.0F * slotA, 2.0F * slotD - c))
  }
  line.Height = vH
  line.Ascent = vA
  line.Descent = vD
  let baseline = (vH - (vD - vA)) * 0.5F - vA
  if line.Slots.Count > 1 { sortBy[EdSlotGeom](line.Slots, (v EdSlotGeom) -> float64(v.NaturalLeft)) }
  var slotCorr = 0.0F
  for i in 0 ... line.Slots.Count {
    let s = line.Slots[i]
    line.Slots[i] = s with { Y = Single.IsNaN(s.Y) ? 0.0F : baseline - s.Y, X = s.NaturalLeft + slotCorr }
    slotCorr += s.Width - s.NaturalWidth
  }
  if special || line.Slots.Count != 0 { appendPaintRuns(line, p, dStart, dEnd, shape, slotCorr) }
  lines.Add(line)
  return line
}

private func shapeLine(p EdPara, s int32, e int32, st TextResolvedStyle) ShapedText ->
  TextLineShaper.Styled(p.Text, p.Resolution, p.BaseStyle!!.Direction, s, e, st)

private func appendPaintRuns(line TextEditorVisualLine, p EdPara, dStart int32, dEnd int32,
  shape ShapedText, slotCorr float32) {
  let baseStyle = p.BaseStyle!!
  var (cursor, corr) = (dStart, 0.0F)
  for seg in p.Segments {
    let end = seg.DisplayStart + seg.DisplayLength
    if end <= dStart || seg.DisplayStart >= dEnd { continue }
    let (s, e) = (Math.Max(seg.DisplayStart, dStart), Math.Min(end, dEnd))
    if s > cursor { corr += addRun(line, p, cursor, s, dStart, shape, corr, baseStyle) }
    if seg.Slot.Active {
      for slot in line.Slots {
        if slot.DisplayStart == seg.DisplayStart { corr += slot.Width - slot.NaturalWidth }
      }
    } else if e > s { corr += addRun(line, p, s, e, dStart, shape, corr, seg.Style) }
    cursor = e
  }
  if cursor < dEnd { corr += addRun(line, p, cursor, dEnd, dStart, shape, corr, baseStyle) }
  line.StyleWidthCorrection = corr - slotCorr
}

private func addRun(line TextEditorVisualLine, p EdPara, start int32, end int32,
  dStart int32, shape ShapedText, corr float32, style TextResolvedStyle) float32 {
  let run = shapeLine(p, start, end, style)
  let ns = shape.CaretX(start - dStart, int32(TextAffinity.Downstream))
  let ne = shape.CaretX(end - dStart, int32(TextAffinity.Upstream))
  let segs = style.Decoration != TextDecoration.None && run.GlyphCount > 0
    ? run.SelectionRects(0, end - start) : nil
  line.Runs.Add(TextPaintRun{
    Shape: run, X: MathF.Min(ns, ne) + corr, DisplayStart: start, DisplayLength: end - start,
    Style: style, DecorationSegments: segs != nil && segs.Length > 0 ? segs : nil,
  })
  let adj = run.Width - MathF.Abs(ne - ns)
  if adj != 0.0F {
    let right = MathF.Max(ns, ne)
    for i in 0 ... line.Slots.Count {
      if line.Slots[i].NaturalLeft >= right {
        line.Slots[i] = line.Slots[i] with { X = line.Slots[i].X + adj }
      }
    }
  }
  return adj
}

private func resolveParagraph(snap TextSnapshot, line int32, projs List[EdProj],
  styles List[EdStyle], n Node, state TextEditorRenderState, key EdKey) EdPara {
  let (source, baseStyle) = (snap.GetLineRange(line), state.BaseStyle(n, key))
  let res = EdPara{ Source: source, BaseStyle: baseStyle }
  var (display, cursor) = ("", source.Start)
  let srcEnd = source.Start + source.Length
  for pi in 0 ... projs.Count + 1 {
    let done = pi == projs.Count
    let p = done ? EdProj{} : projs[pi]
    let (end, ins) = (p.Range.Start + p.Range.Length, p.Composition && p.Range.Length == 0)
    if !done && (ins ? (p.Range.Start < source.Start || p.Range.Start > srcEnd)
      : (end <= source.Start || p.Range.Start >= srcEnd)) { continue }
    let start = done ? srcEnd : Math.Max(p.Range.Start, cursor)
    if start > cursor {
      appendSource(res, ref display, snap.GetText(TextRange{ Start: cursor, Length: start - cursor }),
        cursor, styles, baseStyle, state.TabWidth, n)
    }
    if done { break }
    if p.Range.Start >= source.Start && (p.Range.Start < srcEnd || ins) {
      let style = styleAt(styles, p.Range.Start, baseStyle, n)
      let pText = TextLayouts.transformText(p.Text, style.Transform)
      let dStart = display.Length
      display = display + pText
      let s0 = p.Composition ? Math.Clamp(p.CompStart, 0, p.Text.Length) : 0
      let s1 = p.Composition ? Math.Clamp(s0 + p.CompLength, s0, p.Text.Length) : 0
      res.Segments.Add(EdSeg(TextRange{ Start: p.Range.Start - source.Start, Length: p.Range.Length }, dStart, pText.Length,
        p.Composition ? compOff(p.Text, s0, style.Transform) : 0,
        p.Composition ? compOff(p.Text, s1, style.Transform) : 0,
        p.Atomic, p.Composition, p.Slot, style))
    }
    cursor = Math.Min(Math.Max(cursor, end), srcEnd)
  }
  res.Text = display
  res.Resolution = state.paragraphRes(n, display, key.Fp)
  return res
}

private func compOff(text string, off int32, tr TextTransform) int32 ->
  tr == TextTransform.None ? off : TextLayouts.transformText(text.Substring(0, off), tr).Length

private func appendSource(res EdPara, ref display string, text string, start int32,
  styles List[EdStyle], baseStyle TextResolvedStyle, tabWidth int32, n Node) {
  var cursor = 0
  while cursor < text.Length {
    let abs = start + cursor
    let style = styleAt(styles, abs, baseStyle, n)
    var boundary = start + text.Length
    for item in styles {
      let (s, e) = (item.Range.Start, item.Range.Start + item.Range.Length)
      if s > abs && s < boundary { boundary = s }
      if e > abs && e < boundary { boundary = e }
    }
    let end = Math.Max(cursor + 1, boundary > abs ? boundary - start : text.Length)
    let chunk = text.Substring(cursor, end - cursor)
    var tc = 0
    while tc < chunk.Length {
      let tab = chunk.IndexOf('\t', tc)
      let te = tab < 0 ? chunk.Length : tab
      if te > tc { appendTransformed(res, ref display, chunk.Substring(tc, te - tc), abs + tc, style) }
      if tab < 0 { break }
      let cols = UnicodeGraphemes.Starts(display).Length
      appendSeg(res, ref display, String(' ', tabWidth - cols % tabWidth), abs + tab, 1, style, true)
      tc = tab + 1
    }
    cursor = end
  }
}

private func appendTransformed(res EdPara, ref display string, text string,
  start int32, style TextResolvedStyle) {
  if style.Transform == TextTransform.None {
    appendSeg(res, ref display, text, start, text.Length, style, false)
    return
  }
  let starts = UnicodeGraphemes.Starts(text)
  var runStart = 0
  for i in 0 ... starts.Length + 1 {
    let done = i == starts.Length
    let cs = done ? text.Length : starts[i]
    let ce = done ? text.Length : (i + 1 < starts.Length ? starts[i + 1] : text.Length)
    let src = done ? "" : text.Substring(cs, ce - cs)
    let tr = done ? "" : TextLayouts.transformText(src, style.Transform)
    if !done && tr.Length == src.Length { continue }
    if cs > runStart {
      let run = text.Substring(runStart, cs - runStart)
      appendSeg(res, ref display, TextLayouts.transformText(run, style.Transform),
        start + runStart, run.Length, style, false)
    }
    if !done { appendSeg(res, ref display, tr, start + cs, src.Length, style, true) }
    runStart = ce
  }
}

private func appendSeg(res EdPara, ref display string, text string, srcStart int32,
  srcLen int32, style TextResolvedStyle, atomic bool) {
  let dStart = display.Length
  display = display + text
  res.Segments.Add(EdSeg(TextRange{ Start: srcStart - res.Source.Start, Length: srcLen },
    dStart, text.Length, 0, 0, atomic, false, EdSlot{}, style))
}

private func editorProjections(state TextEditorRenderState, w float32) List[EdProj] {
  let values = state.projScratch
  values.Clear()
  for li in 0 ... state.LayerCount {
    let layer = state.Layer(li)
    for p in state.layerProjs(li) {
      let slot = p.Kind == TextProjectionKind.InlineSlot || p.Kind == TextProjectionKind.BlockSlot
      let key = textEditorSlotKey(layer, p)
      var (sw, sh, sbl) = (0.0F, 0.0F, cast[float32?](nil))
      if slot { state.slotSize(key, w, out sw, out sh, out sbl) }
      values.Add(EdProj(p.Range, p.Kind == TextProjectionKind.Replacement ? p.Text : (slot ? "\uFFFC" : ""),
        true, false, 0, 0, EdSlot(slot, p.Kind == TextProjectionKind.BlockSlot, key, sw, sh, sbl)))
    }
  }
  if let c = state.Composition {
    values.Add(EdProj(c.Range, c.Text, true, true, c.SelectionStart, c.SelectionLength, EdSlot{}))
  }
  sortBy[EdProj](values, (v EdProj) -> float64(v.Range.Start))
  return values
}

private func editorStyles(state TextEditorRenderState, rev int64) List[EdStyle] {
  if state.stylesRev == rev { return state.styleScratch }
  state.stylesRev = Int64.MinValue
  let values = state.styleScratch
  values.Clear()
  var order = 0
  for li in 0 ... state.LayerCount {
    for span in state.layerStyles(li) {
      values.Add(EdStyle(span.Range, span.Style, order))
      order++
    }
  }
  sortBy[EdStyle](values, (v EdStyle) -> float64(v.Range.Start))
  var maxEnd = Int32.MinValue
  for v in values {
    maxEnd = Math.Max(maxEnd, v.Range.Start + v.Range.Length)
    v.PrefixMaxEnd = maxEnd
  }
  state.stylesRev = rev
  return values
}

private func filterProjections(values List[EdProj], source TextRange, res List[EdProj]) {
  var lo = TextLowerBound(values.Count, i -> values[i].Range.Start < source.Start)
  while lo > 0 && values[lo - 1].Range.Start + values[lo - 1].Range.Length > source.Start { lo-- }
  let sEnd = source.Start + source.Length
  for i in lo ... values.Count {
    let v = values[i]
    if v.Range.Start > sEnd { break }
    let ins = v.Composition && v.Range.Length == 0
    if ins ? (v.Range.Start >= source.Start && v.Range.Start <= sEnd)
      : (v.Range.Start + v.Range.Length > source.Start && v.Range.Start < sEnd) { res.Add(v) }
  }
}

private func filterStyles(values List[EdStyle], source TextRange, res List[EdStyle]) {
  let sEnd = source.Start + source.Length
  for i in TextLowerBound(values.Count, j -> values[j].PrefixMaxEnd <= source.Start) ... values.Count {
    let v = values[i]
    if v.Range.Start > sEnd { break }
    if v.Range.Start + v.Range.Length > source.Start { res.Add(v) }
  }
  sortBy[EdStyle](res, (v EdStyle) -> float64(v.Order))
}

private func styleAt(styles List[EdStyle], off int32, baseStyle TextResolvedStyle, n Node) TextResolvedStyle {
  var res = baseStyle
  for item in styles {
    if off < item.Range.Start || off >= item.Range.Start + item.Range.Length { continue }
    if Object.ReferenceEquals(res, baseStyle) { res = TextResolvedStyles.Copy(baseStyle) }
    TextResolvedStyles.Apply(res, item.Declaration, n)
  }
  return res
}

private func mapParaOff(p EdPara, pos int32, aff TextAffinity, toDisp bool) int32 {
  for seg in p.Segments {
    let source = p.Source.Start + seg.Local.Start
    let (s0, sLen) = toDisp ? (source, seg.Local.Length) : (seg.DisplayStart, seg.DisplayLength)
    let (d0, dLen) = toDisp ? (seg.DisplayStart, seg.DisplayLength) : (source, seg.Local.Length)
    if pos >= s0 && pos <= s0 + sLen {
      return !seg.Atomic ? d0 + Math.Min(pos - s0, dLen)
        : (sLen != 0 && pos == s0 ? d0 : (sLen != 0 && pos == s0 + sLen ? d0 + dLen
          : (aff == TextAffinity.Upstream ? d0 : d0 + dLen)))
    }
  }
  return toDisp ? (pos <= p.Source.Start ? 0 : p.Text.Length)
    : (pos <= 0 ? p.Source.Start : p.Source.Start + p.Source.Length)
}

private func lineIndex(layout TextEditorVisualLayout, pos TextPosition) int32 {
  var fb = -1
  for i in 0 ... layout.Lines.Count {
    let l = layout.Lines[i]
    if pos.Offset < l.SourceStart || pos.Offset > l.SourceEnd { continue }
    fb = i
    if (pos.Offset > l.SourceStart && pos.Offset < l.SourceEnd)
      || (pos.Offset == l.SourceStart && pos.Affinity == TextAffinity.Downstream)
      || (pos.Offset == l.SourceEnd && pos.Affinity == TextAffinity.Upstream) { return i }
  }
  return fb >= 0 ? fb : layout.Lines.Count - 1
}

private func layerRevision(state TextEditorRenderState) int64 {
  var r = 17L
  for i in 0 ... state.LayerCount { r = r * 31L + state.layerRev(i) }
  return r
}

private func fontFingerprint(n Node) int32 -> HashCode.Combine(
  HashCode.Combine(n.FontFamily, n.Language, TextLayouts.fontSize(n), n.FontWeight,
    int32(n.FontStyle), TextLayouts.letterSpacing(n), n.LineHeight, int32(n.Direction)),
  int32(n.TextWrap), int32(n.TextTransform), FontRegistry.Generation)

private func paintFingerprint(n Node) int32 -> HashCode.Combine(
  n.Color, int32(n.TextDecoration), n.TextStrokeWidth.Value, int32(n.TextStrokeWidth.Unit),
  n.TextStrokeColor, n.TextShadows?.GetHashCode() ?? 0)

private func caretBox(n Node, l TextEditorVisualLine, idx int32, aff TextAffinity, scrolled bool) Rect {
  let sc = scrolled ? TextEditorLayouts.ScrollPoint(n) : TransformPoint{ Valid: true }
  let x = TextEditorLayouts.editorLineOffset(n, l, BoxGeometry.ContentWidth(n))
    + TextEditorLayouts.CaretX(l, idx, aff)
  return Rect{ X: TextContentX(n) + x - sc.X, Y: TextContentY(n) + l.Top - sc.Y, W: 1.5F, H: l.Height }
}

private func caretRect(n Node, l TextEditorVisualLayout, pos TextPosition, scrolled bool = true) Rect ->
  if let v = TextEditorLayouts.LineForPosition(l, pos) {
    caretBox(n, v, TextEditorLayouts.DisplayOffsetForSource(v.Paragraph, pos.Offset, pos.Affinity)
      - v.DisplayStart, pos.Affinity, scrolled)
  } else { Rect{ X: TextContentX(n) + l.GutterWidth, Y: TextContentY(n), W: 1.5F, H: l.LineHeight } }

private func findComp(l TextEditorVisualLine, c TextComposition) EdSeg? {
  let start = c.Range.Start - l.Paragraph.Source.Start
  for s in l.Paragraph.Segments {
    if s.Composition && s.Local.Start == start && s.Local.Length == c.Range.Length { return s }
  }
  return nil
}

private func revealAxis(p float32, sz float32, lo float32, hi float32, cur float32,
  s float32, pad float32 = 0.0F) float32 {
  let v = p + sz > cur + hi ? MathF.Ceiling((p + sz - hi) * s) / s : cur
  return p < v + lo ? MathF.Floor((p - lo - pad) * s) / s : v
}

private func hitPos(l TextEditorVisualLine, x float32, inside bool = false) TextPosition {
  let h = TextEditorLayouts.HitTest(l, x, inside)
  let aff = TextAffinity(h.Affinity)
  return TextPosition{ Offset: mapParaOff(l.Paragraph, l.DisplayStart + h.Index, aff, false), Affinity: aff }
}

private func hitTestEd(n Node, layout TextEditorVisualLayout, localX float32,
  localY float32, inside bool = false) TextPosition {
  let sc = TextEditorLayouts.ScrollPoint(n)
  let (x, y) = (localX - TextContentX(n) + sc.X, localY - TextContentY(n) + sc.Y)
  var sel TextEditorVisualLine? = nil
  for l in layout.Lines {
    if y >= l.Top && y < l.Top + l.Height {
      sel = l
      break
    }
  }
  if sel == nil && layout.Lines.Count > 0 {
    sel = y < layout.Lines[0].Top ? layout.Lines[0] : layout.Lines[layout.Lines.Count - 1]
  }
  return if let line = sel {
    hitPos(line, x - TextEditorLayouts.editorLineOffset(n, line, BoxGeometry.ContentWidth(n)), inside)
  } else { TextPosition{ Offset: 0, Affinity: TextAffinity.Downstream } }
}

private func visualCarets(line TextEditorVisualLine) List[EdCaret] {
  let (values, starts) = (List[EdCaret](), UnicodeGraphemes.Starts(line.Paragraph.Text))
  for i in 0 ... starts.Length + 1 {
    let d = i == starts.Length ? line.Paragraph.Text.Length : starts[i]
    if d < line.DisplayStart || d > line.DisplayStart + line.DisplayLength { continue }
    var atomic = false
    for seg in line.Paragraph.Segments {
      if seg.Atomic && d > seg.DisplayStart && d < seg.DisplayStart + seg.DisplayLength { atomic = true }
    }
    if atomic { continue }
    for av in 0 ... 2 {
      let aff = TextAffinity(av)
      let c = EdCaret(TextEditorLayouts.CaretX(line, d - line.DisplayStart, aff),
        TextPosition{ Offset: mapParaOff(line.Paragraph, d, aff, false), Affinity: aff })
      if !values.Contains(c) { values.Add(c) }
    }
  }
  sortBy[EdCaret](values, (v EdCaret) -> float64(v.X))
  return values
}

private func copyRects(shape ShapedText, start int32, end int32, ox float32,
  split TextEditorVisualLine?, rectOff int32, dest Span[float32], ref idx int32, ref w int32) {
  let vals = stackalloc[64]float32
  let rc = shape.SelectionRectCount(start, end)
  var off = 0
  while off < rc {
    let n = shape.CopySelectionRects(start, end, off, vals)
    if n == 0 { break }
    var v = 0
    while v + 1 < n {
      var (l, r) = (vals[v] + ox, vals[v + 1] + ox)
      if let line = split {
        for s in line.Slots {
          if s.NaturalRight <= l || s.NaturalLeft >= r { continue }
          if l < s.NaturalLeft { emitRect(expandedSlotX(line, l), s.X, rectOff, dest, ref idx, ref w) }
          l = s.NaturalRight
        }
        if l < r { emitRect(expandedSlotX(line, l), expandedSlotX(line, r), rectOff, dest, ref idx, ref w) }
      } else { emitRect(l, r, rectOff, dest, ref idx, ref w) }
      v += 2
    }
    off += n / 2
  }
}

private func emitRect(l float32, r float32, rectOff int32, dest Span[float32],
  ref idx int32, ref w int32) {
  if idx >= rectOff && w + 1 < dest.Length {
    dest[w] = l
    dest[w + 1] = r
    w += 2
  }
  idx++
}

private func expandedSlotX(line TextEditorVisualLine, x float32) float32 {
  var v = x
  for s in line.Slots { if x >= s.NaturalRight { v += s.Width - s.NaturalWidth } }
  return v
}

private func measureRange(p EdPara, start int32, end int32) float32 {
  let baseStyle = p.BaseStyle!!
  using let shape = shapeLine(p, start, end, baseStyle)
  var width = shape.Width
  for seg in p.Segments {
    let (s0, s1) = (Math.Max(seg.DisplayStart, start), Math.Min(seg.DisplayStart + seg.DisplayLength, end))
    if s1 <= s0 { continue }
    let nat = MathF.Abs(shape.CaretX(s1 - start, int32(TextAffinity.Upstream))
      - shape.CaretX(s0 - start, int32(TextAffinity.Downstream)))
    let act = if seg.Slot.Active {
      seg.Slot.Block && end > start ? width : (seg.Slot.W > 0.0F ? seg.Slot.W : nat)
    } else if seg.Style != baseStyle {
      using let styled = shapeLine(p, s0, s1, seg.Style)
      styled.Width
    } else { nat }
    width += act - nat
  }
  return width
}

internal class TextEditorLayouts {
  shared {
    internal func LineNumberDigits(count int32) int32 ->
      count < 10 ? 1 : int32(Math.Floor(Math.Log10(float64(count)))) + 1
    internal func GutterWidth(n Node) float32 ->
      n.EditorShowLineNumbers && n.EditorState != nil ? edLayoutOf(n).GutterWidth : 0.0F
    internal func TextLeft(n Node) float32 -> BoxGeometry.ContentLeft(n) + GutterWidth(n)
    internal func InGutter(n Node, localX float32) bool ->
      n.EditorShowLineNumbers && localX >= TextContentX(n) && localX < TextLeft(n) - n.Rect.X

    internal func ScrollPoint(n Node, verticalOnly bool = false) TransformPoint ->
      if let s = n.EditorState {
        TransformGeometry.ContentPoint(n, 0.0F, 0.0F,
          verticalOnly ? 0.0F : float32(s.Controller.ScrollTargetX), float32(s.Controller.ScrollTargetY))
      } else { TransformPoint{ Valid: true } }

    internal func ScrollViewportChanged(n Node) bool {
      guard let s = n.EditorState, let l = s.Layout
        && !s.Dirty && l.Version == s.PresentationVersion else { return true }
      if l.HeightConstraint < 0.0F { return false }
      if l.Lines.Count == 0 { return true }
      let snap = s.Snapshot()
      let first = Math.Max(0, lineAtY(s, snap, ScrollPoint(n).Y, l.Key) - n.EditorOverscanLines)
      let last = Math.Min(snap.LineCount,
        first + int32(l.HeightConstraint / l.LineHeight) + 1 + n.EditorOverscanLines * 2)
      return snap.GetLineIndex(l.Lines[0].Paragraph.Source.Start) != first
        || snap.GetLineIndex(l.Lines[l.Lines.Count - 1].Paragraph.Source.Start) + 1 != last
    }

    internal func For(n Node, requestedWidth float32, requestedHeight float32,
      measuring bool = false) TextEditorVisualLayout {
      let ret = !measuring && n.RetainedLayoutTransition != nil
      let (w, h) = (ret ? BoxGeometry.ContentWidth(n, true) : requestedWidth,
        ret ? BoxGeometry.ContentHeight(n, true) : requestedHeight)
      guard let state = n.EditorState else {
        throw InvalidOperationException("Text editor node has no render state")
      }
      let rev = layerRevision(state)
      if let c = state.Layout && !state.Dirty && c.Version == state.PresentationVersion
        && c.LayerRevision == rev && c.ConstraintWidth == w && c.HeightConstraint == h
        && c.ViewportWidth == edViewWidth(n, w) && c.Key.Paint == paintFingerprint(n) { return c }
      let layout = buildEdLayout(n, state, state.Snapshot(), w, h, rev, fontFingerprint(n))
      state.Layout = layout
      state.Dirty = false
      if layout.AnchorShift != 0.0F { ScrollState.ShiftEditor(n, layout.AnchorShift) }
      return layout
    }

    internal func Invalidate(n Node) {
      if let s = n.EditorState {
        s.Dirty = true
        s.Layout = nil
      }
      FlexLayoutEngine.Invalidate(n)
    }

    internal func disposePara(value EdParaLayout) {
      for line in value.Lines {
        line.Shape?.Dispose()
        line.LineNumberShape?.Dispose()
        for run in line.Runs { run.Shape?.Dispose() }
      }
    }

    internal func DisplayOffsetForSource(p EdPara, source int32, affinity TextAffinity) int32 ->
      mapParaOff(p, source, affinity, true)

    internal func LineForPosition(layout TextEditorVisualLayout, position TextPosition) TextEditorVisualLine? {
      let i = lineIndex(layout, position)
      return i < 0 ? nil : layout.Lines[i]
    }

    internal func ExpandAtomicRange(n Node, textRange TextRange) TextRange {
      if textRange.Length == 0 { return textRange }
      guard let state = n.EditorState else { return textRange }
      var (start, end, changed) = (textRange.Start, textRange.Start + textRange.Length, true)
      while changed {
        changed = false
        for i in 0 ... state.LayerCount {
          for p in state.layerProjs(i) {
            let pe = p.Range.Start + p.Range.Length
            if start >= pe || p.Range.Start >= end { continue }
            let (ns, ne) = (Math.Min(start, p.Range.Start), Math.Max(end, pe))
            if ns != start || ne != end {
              start = ns
              end = ne
              changed = true
            }
          }
        }
      }
      return TextRange{ Start: start, Length: end - start }
    }

    internal func CaretRect(n Node, position TextPosition, scrolled bool = true) Rect ->
      caretRect(n, edLayoutOf(n), position, scrolled)

    internal func TryCaretRectForGeometry(n Node, position TextPosition, out rect Rect) bool {
      rect = Rect{}
      let valid = position.Affinity == TextAffinity.Upstream || position.Affinity == TextAffinity.Downstream
      guard let state = n.EditorState, let layout = CurrentForGeometry(n),
        let line = LineForPosition(layout, position) else { return false }
      if !valid || position.Offset < 0 || position.Offset > state.Document.Length
        || position.Offset < line.SourceStart || position.Offset > line.SourceEnd { return false }
      rect = caretRect(n, layout, position)
      return true
    }

    internal func CompositionCaretRect(n Node, comp TextComposition, scrolled bool = true) Rect {
      if let sel = comp.EffectiveSelection {
        let off = sel.Active.Offset
        if off < comp.Range.Start || off > comp.Range.Start + comp.Text.Length {
          let src = off <= comp.Range.Start ? off : off - comp.Text.Length + comp.Range.Length
          return CaretRect(n, TextPosition{ Offset: src, Affinity: sel.Active.Affinity }, scrolled)
        }
      }
      let layout = edLayoutOf(n)
      for i in 0 ... layout.Lines.Count {
        let l = layout.Lines[i]
        guard let seg = findComp(l, comp) else { continue }
        let off = comp.EffectiveSelection != nil
          ? compOff(comp.Text, comp.EffectiveSelection!!.Active.Offset - comp.Range.Start, seg.Style.Transform)
          : seg.CompStart
        let abs = seg.DisplayStart + off
        if abs < l.DisplayStart || abs > l.DisplayStart + l.DisplayLength { continue }
        let caret = abs - l.DisplayStart
        if caret == l.DisplayLength && i + 1 < layout.Lines.Count
          && layout.Lines[i + 1].Paragraph == l.Paragraph
          && layout.Lines[i + 1].DisplayStart == l.DisplayStart + l.DisplayLength { continue }
        return caretBox(n, l, caret, TextAffinity.Downstream, scrolled)
      }
      return CaretRect(n, TextPosition{ Offset: comp.Range.Start, Affinity: TextAffinity.Downstream }, scrolled)
    }

    internal func CompositionDisplayRange(line TextEditorVisualLine, comp TextComposition,
      out start int32, out end int32) bool {
      start = 0
      end = 0
      guard let seg = findComp(line, comp) else { return false }
      let segEnd = seg.DisplayStart + seg.DisplayLength
      let ds = Math.Clamp(seg.DisplayStart + seg.CompStart, seg.DisplayStart, segEnd)
      let de = Math.Clamp(seg.DisplayStart + seg.CompEnd, ds, segEnd)
      start = Math.Clamp(ds - line.DisplayStart, 0, line.DisplayLength)
      end = Math.Clamp(de - line.DisplayStart, 0, line.DisplayLength)
      return true
    }

    internal func ScrollExtent(n Node) Point {
      let (l, sc) = (edLayoutOf(n), TransformGeometry.PixelDensity(n))
      let cw = MathF.Ceiling((l.ContentWidth + 1.5F) * sc) / sc
      return Point{ X: float64(n.TextWrap == TextWrap.Wrap ? MathF.Min(cw, l.ViewportWidth) : cw),
        Y: float64(l.ContentHeight) }
    }

    internal func FollowCaret(n Node, position TextPosition) {
      guard let s = n.EditorState else { return }
      ScrollState.StopMomentum(n)
      s.Controller.ScrollRequest = TextEditorScrollRequest{ Reveal: position }
      ScrollState.SyncEditor(n)
    }

    internal func RevealOffset(n Node, position TextPosition) Point {
      let state = n.EditorState!!
      let (layout, scroll) = (edLayoutOf(n), ScrollPoint(n))
      var vis = false
      for l in layout.Lines {
        if position.Offset >= l.SourceStart && position.Offset <= l.SourceEnd { vis = true }
      }
      if !vis {
        let snap = state.Snapshot()
        return Point{ X: float64(scroll.X),
          Y: float64(yForLine(state, snap, snap.GetLineIndex(position.Offset), layout.Key)) }
      }
      let (r, s) = (caretRect(n, layout, position, true), TransformGeometry.PixelDensity(n))
      let x = revealAxis(r.X + scroll.X, r.W, TextLeft(n) - n.Rect.X,
        TextContentX(n) + BoxGeometry.ViewportWidth(n), scroll.X, s)
      if position.Offset == state.Document.Length { return Point{ X: float64(x), Y: Single.MaxValue } }
      let top = TextContentY(n)
      return Point{ X: float64(x), Y: float64(revealAxis(r.Y + scroll.Y, r.H, top,
        top + BoxGeometry.ViewportHeight(n), scroll.Y, s, state.TopInset)) }
    }

    internal func SlotOrigin(n Node, key string) Rect? {
      let (w, ch) = (BoxGeometry.ContentWidth(n), BoxGeometry.ContentHeight(n))
      let layout = For(n, w, ch)
      let (left, top) = (TextLeft(n) - n.Rect.X, TextContentY(n))
      for l in layout.Lines {
        for slot in l.Slots {
          if slot.Key != key { continue }
          let x = slot.Block ? left : left + editorLineOffset(n, l, w) - layout.GutterWidth + slot.X
          let y = top + l.Top + slot.Y
          let sc = ScrollPoint(n, slot.Block)
          return x - sc.X + slot.Width <= left || x - sc.X >= left + layout.TextWidth
            || y - sc.Y + slot.Height <= top || y - sc.Y >= top + ch
            ? nil : Rect{ X: x, Y: y, W: slot.Width, H: slot.Height }
        }
      }
      return nil
    }

    internal func HitTest(n Node, localX float32, localY float32, inside bool = false) TextPosition ->
      hitTestEd(n, edLayoutOf(n), localX, localY, inside)

    internal func TryHitTestForGeometry(n Node, localX float32, localY float32,
      out position TextPosition) bool {
      position = TextPosition{}
      guard let layout = CurrentForGeometry(n) && !InGutter(n, localX) else { return false }
      position = hitTestEd(n, layout, localX, localY)
      return true
    }

    internal func CurrentForGeometry(n Node) TextEditorVisualLayout? {
      guard let s = n.EditorState, let l = s.Layout else { return nil }
      let w = BoxGeometry.ContentWidth(n, true)
      return s.Dirty || l.Version != s.PresentationVersion || l.ConstraintWidth != w
        || l.HeightConstraint != BoxGeometry.ContentHeight(n, true)
        || l.ViewportWidth != edViewWidth(n, w) ? nil : l
    }

    internal func PrepareCurrentGeometry(n Node) {
      if n.EditorState != nil {
        let _ = For(n, BoxGeometry.ContentWidth(n, true), BoxGeometry.ContentHeight(n, true))
      }
    }

    internal func MoveVertical(n Node, position TextPosition, desiredX float32,
      delta int32, page bool) TextPosition? {
      let layout = edLayoutOf(n)
      let current = lineIndex(layout, position)
      if current < 0 { return nil }
      var line = layout.Lines[Math.Clamp(current + delta, 0, layout.Lines.Count - 1)]
      if page {
        let src = layout.Lines[current]
        var y = src.RelativeTop + src.Height * 0.5F + float32(delta) * BoxGeometry.ViewportHeight(n)
        let state = n.EditorState!!
        let snap = state.Snapshot()
        var (idx, up) = (snap.GetLineIndex(src.Paragraph.Source.Start), false)
        let (projs, styles) = (editorProjections(state, layout.ParagraphWidth),
          editorStyles(state, layout.LayerRevision))
        while true {
          let p = cachedParagraph(n, state, snap, idx, projs, styles, layout.Key)
          if up { y += p.Height }
          if y < 0.0F && idx > 0 {
            idx--
            up = true
            continue
          }
          if y >= p.Height && idx + 1 < snap.LineCount {
            y -= p.Height
            idx++
            up = false
            continue
          }
          line = p.Lines[0]
          for c in p.Lines { if c.RelativeTop <= y { line = c } }
          break
        }
      }
      let off = editorLineOffset(n, line, BoxGeometry.ContentWidth(n)) - layout.GutterWidth
      return hitPos(line, desiredX - off)
    }

    internal func MoveHorizontal(n Node, position TextPosition, direction int32) TextPosition? {
      let layout = edLayoutOf(n)
      let li = direction == 0 ? -1 : lineIndex(layout, position)
      if li < 0 { return nil }
      let cands = visualCarets(layout.Lines[li])
      if cands.Count == 0 { return nil }
      var (cur, dist) = (0, Single.MaxValue)
      for i in 0 ... cands.Count {
        if cands[i].Pos.Offset != position.Offset { continue }
        if cands[i].Pos.Affinity == position.Affinity {
          cur = i
          break
        }
        if MathF.Abs(cands[i].X) < dist {
          dist = MathF.Abs(cands[i].X)
          cur = i
        }
      }
      let step = direction < 0 ? -1 : 1
      var i = cur + step
      while i >= 0 && i < cands.Count {
        if (cands[i].X - cands[cur].X) * float32(step) > 0.01F { return cands[i].Pos }
        i += step
      }
      let nl = li + step
      if nl >= 0 && nl < layout.Lines.Count {
        let adj = visualCarets(layout.Lines[nl])
        return adj.Count == 0 ? nil : adj[step < 0 ? adj.Count - 1 : 0].Pos
      }
      return cands[cur].Pos
    }

    internal func editorLineOffset(n Node, line TextEditorVisualLine, width float32) float32 {
      let g = GutterWidth(n)
      let tw = width < 0.0F ? width
        : MathF.Max(0.0F, edViewWidth(n, width) - g - (n.TextWrap == TextWrap.Wrap ? 1.5F : 0.0F))
      return g + TextLayouts.lineOffset(n, line.Width, line.Shape?.RightToLeft ?? false, tw)
    }

    internal func CaretX(line TextEditorVisualLine, index int32, affinity TextAffinity) float32 {
      let d = line.DisplayStart + index
      for s in line.Slots {
        let end = s.DisplayStart + s.DisplayLength
        if d == s.DisplayStart { return s.LogicalStart }
        if d == end { return s.LogicalEnd }
        if d > s.DisplayStart && d < end {
          return affinity == TextAffinity.Upstream ? s.LogicalStart : s.LogicalEnd
        }
      }
      if TextCaretXInRuns(line.Runs, d, int32(affinity), out var rx) { return rx }
      return expandedSlotX(line, line.Shape?.CaretX(index, int32(affinity)) ?? 0.0F)
    }

    internal func HitTest(line TextEditorVisualLine, x float32, inside bool = false) TextHit {
      var adj = x
      for slot in line.Slots {
        if x >= slot.X && x <= slot.X + slot.Width {
          let toEnd = x - slot.X > slot.Width * 0.5F
          return TextHit{ Index: slot.DisplayStart - line.DisplayStart + (toEnd ? slot.DisplayLength : 0),
            Affinity: int32(toEnd ? TextAffinity.Downstream : TextAffinity.Upstream) }
        }
        if x > slot.X + slot.Width { adj += slot.NaturalWidth - slot.Width }
      }
      if line.Runs.Count != 0 { return TextHitTestRuns(line.Runs, line.DisplayStart, x, inside) }
      return line.Shape?.HitTest(adj, inside) ?? TextHit{}
    }

    internal func CopySelectionRectsForGeometry(line TextEditorVisualLine, start int32,
      end int32, rectOffset int32, destination Span[float32], out required int32) int32 {
      required = 0
      guard let shape = line.Shape && start < end && rectOffset >= 0 else { return 0 }
      if line.Runs.Count == 0 && line.Slots.Count == 0 {
        required = shape.SelectionRectCount(start, end)
        return shape.CopySelectionRects(start, end, rectOffset, destination)
      }
      var (idx, w) = (0, 0)
      if line.Runs.Count != 0 {
        for r in line.Runs {
          guard let rs = r.Shape else { continue }
          let s0 = Math.Max(line.DisplayStart + start, r.DisplayStart) - r.DisplayStart
          let s1 = Math.Min(line.DisplayStart + end, r.DisplayStart + r.DisplayLength) - r.DisplayStart
          if s1 > s0 { copyRects(rs, s0, s1, r.X, nil, rectOffset, destination, ref idx, ref w) }
        }
      } else { copyRects(shape, start, end, 0.0F, line, rectOffset, destination, ref idx, ref w) }
      for slot in line.Slots {
        let s0 = slot.DisplayStart - line.DisplayStart
        if start < s0 + slot.DisplayLength && end > s0 {
          emitRect(slot.X, slot.X + slot.Width, rectOffset, destination, ref idx, ref w)
        }
      }
      required = idx
      return w
    }

    internal func SelectionRects(line TextEditorVisualLine, start int32,
      end int32) IReadOnlyList[float32] {
      guard let shape = line.Shape else { return []float32{} }
      if line.Slots.Count == 0 && line.Runs.Count == 0 { return shape.SelectionRects(start, end) }
      let res = line.selectionRects ??= List[float32]()
      res.Clear()
      let buf = stackalloc[64]float32
      var off = 0
      while true {
        let n = CopySelectionRectsForGeometry(line, start, end, off, buf, out var req)
        for i in 0 ... n { res.Add(buf[i]) }
        off += n / 2
        if n == 0 || off >= req { break }
      }
      var i = 2
      while i + 1 < res.Count {
        let (l, r) = (res[i], res[i + 1])
        var p = i - 2
        while p >= 0 && res[p] > l {
          res[p + 2] = res[p]
          res[p + 3] = res[p + 1]
          p -= 2
        }
        res[p + 2] = l
        res[p + 3] = r
        i += 2
      }
      var w = 0
      i = 0
      while i + 1 < res.Count {
        if w > 0 && res[i] <= res[w - 1] + 0.001F { res[w - 1] = MathF.Max(res[w - 1], res[i + 1]) }
        else {
          res[w] = res[i]
          res[w + 1] = res[i + 1]
          w += 2
        }
        i += 2
      }
      if w < res.Count { res.RemoveRange(w, res.Count - w) }
      return res
    }
  }
}
