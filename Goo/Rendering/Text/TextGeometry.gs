package Goo

import System
import System.Collections.Generic

internal data struct TextHit(Index int32, Affinity int32)

private data struct HitPos(Index int32, Affinity int32, X float32) : IComparable[HitPos] {
  internal func Hit() TextHit -> TextHit(Index, Affinity)
  public func CompareTo(o HitPos) int32 ->
    X != o.X ? X.CompareTo(o.X) : Index != o.Index ? Index.CompareTo(o.Index) : o.Affinity.CompareTo(Affinity)
}

private data struct GlyphBox(LogicalStart int32, LogicalEnd int32, X0 float32, X1 float32)
private data struct VisCluster(LogicalStart int32, X0 float32, X1 float32)

internal func TextSubNextClusterGlyph(clusters []uint32, glyph int32) int32 {
  var next = glyph + 1
  while next < clusters.Length && clusters[next] == clusters[glyph] { next++ }
  return next
}

internal func TextLowerBound(count int32, less Func[int32, bool]) int32 {
  var (lo, hi) = (0, count)
  while lo < hi {
    let mid = lo + (hi - lo) / 2
    if less(mid) { lo = mid + 1 } else { hi = mid }
  }
  return lo
}

internal func TextContentX(n Node) float32 -> BoxGeometry.ContentLeft(n) - n.Rect.X
internal func TextContentY(n Node) float32 -> BoxGeometry.ContentTop(n) - n.Rect.Y

internal func TextHitTestRuns(runs List[TextPaintRun], dispStart int32, x float32,
  inside bool = false) TextHit {
  var (best, bestD) = (TextHit{}, Single.MaxValue)
  for r in runs {
    guard let rs = r.Shape else { continue }
    let loc = x - r.X
    let cl = Math.Clamp(loc, 0.0F, rs.Width)
    let d = MathF.Abs(loc - cl)
    if d < bestD {
      let rh = rs.HitTest(cl, inside)
      bestD = d
      best = TextHit(r.DisplayStart - dispStart + rh.Index, rh.Affinity)
    }
    if d == 0.0F { return best }
  }
  return best
}

internal func TextCaretXInRuns(runs List[TextPaintRun], disp int32, aff int32, out x float32) bool {
  for r in runs {
    if let rs = r.Shape && disp >= r.DisplayStart && disp <= r.DisplayStart + r.DisplayLength {
      x = r.X + rs.CaretX(disp - r.DisplayStart, aff)
      return true
    }
  }
  x = 0.0F
  return false
}

internal func TextEllipsizePrefix(text string, maxWidth float32, measure Func[string, float32],
  out limit float32) string {
  limit = maxWidth
  let ell = "\u2026"
  let elems = UnicodeGraphemes.Starts(text)
  if maxWidth < 0.0F { return text + ell }
  if elems.Length == 0 || measure(ell) > maxWidth { return ell }
  var (lo, hi) = (0, elems.Length)
  while lo < hi {
    let mid = lo + (hi - lo + 1) / 2
    let w = measure(text.Substring(0, mid < elems.Length ? elems[mid] : text.Length) + ell)
    if w <= maxWidth { lo = mid } else {
      hi = mid - 1
      limit = w
    }
  }
  return text.Substring(0, lo < elems.Length ? elems[lo] : text.Length) + ell
}

internal class TextGeometry {
  private let up []float32
  private let down []float32
  private let stops []HitPos
  private let boxes []GlyphBox
  private var selStart int32 = -1
  private var selEnd int32 = -1
  private var selRects []float32 = []float32{}

  private init(up []float32, down []float32, stops []HitPos, boxes []GlyphBox) {
    this.up = up
    this.down = down
    this.stops = stops
    this.boxes = boxes
  }

  shared {
    internal func Build(text string, runs List[ShapedRun], width float32, rtl bool) TextGeometry {
      let len = text.Length
      let (up, down) = ([len + 1]float32, [len + 1]float32)
      Array.Fill(up, Single.NaN)
      Array.Fill(down, Single.NaN)
      let (boxes, visual, logical) = (List[GlyphBox](), List[VisCluster](), List[int32]())
      let owner = TextShaping.AnalysisScratch()
      let scratch = owner.Rent(len)
      try {
        for run in runs {
          if run.Text.Length == 0 { continue }
          visual.Clear()
          logical.Clear()
          var g = 0
          while g < run.Clusters.Length {
            let next = TextSubNextClusterGlyph(run.Clusters, g)
            visual.Add(VisCluster(int32(run.Clusters[g]), run.GlyphEdge(g), run.GlyphEdge(next)))
            logical.Add(int32(run.Clusters[g]))
            g = next
          }
          logical.Sort()
          let starts = UnicodeGraphemes.Starts(run.Text, scratch.GraphemeScalars, scratch.GlyphStarts)
          for c in visual {
            var idx = logical.BinarySearch(c.LogicalStart)
            while idx + 1 < logical.Count && logical[idx + 1] == c.LogicalStart { idx++ }
            let locEnd = idx + 1 < logical.Count ? logical[idx + 1] : run.Text.Length
            let (s, e) = (starts.BinarySearch(c.LogicalStart), starts.BinarySearch(locEnd))
            let first = s >= 0 ? s + 1 : ~s
            let segs = (e >= 0 ? e : ~e) - first + 1
            for i in 0 ... segs + 1 {
              let loc = i == 0 ? c.LogicalStart : i == segs ? locEnd : starts[first + i - 1]
              let t = float32(i) / float32(segs)
              let x = run.RightToLeft ? c.X1 - (c.X1 - c.X0) * t : c.X0 + (c.X1 - c.X0) * t
              if i > 0 && Single.IsNaN(up[run.LogicalStart + loc]) { up[run.LogicalStart + loc] = x }
              if i < segs && Single.IsNaN(down[run.LogicalStart + loc]) { down[run.LogicalStart + loc] = x }
            }
            boxes.Add(GlyphBox(run.LogicalStart + c.LogicalStart, run.LogicalStart + locEnd, c.X0, c.X1))
          }
        }
        if Single.IsNaN(down[0]) { down[0] = rtl ? width : 0.0F }
        if Single.IsNaN(up[len]) { up[len] = rtl ? 0.0F : width }
        let bounds = UnicodeGraphemes.Starts(text, scratch.GraphemeScalars, scratch.GlyphStarts)
        if bounds.Count == 0 || bounds[0] != 0 { bounds.Insert(0, 0) }
        if bounds[bounds.Count - 1] != len { bounds.Add(len) }
        let pos = List[HitPos](bounds.Count)
        for b in bounds {
          if !Single.IsNaN(up[b]) { pos.Add(HitPos(b, int32(TextAffinity.Upstream), up[b])) }
          if !Single.IsNaN(down[b]) && (Single.IsNaN(up[b]) || MathF.Abs(down[b] - up[b]) > 0.01F) {
            pos.Add(HitPos(b, int32(TextAffinity.Downstream), down[b]))
          }
        }
        pos.Sort()
        return TextGeometry(up, down, pos.ToArray(), boxes.ToArray())
      } finally { owner.Return(scratch) }
    }
  }

  private func pick(a float32, b float32) float32 -> !Single.IsNaN(a) ? a : b
  private func lbX(x float32) int32 -> TextLowerBound(stops.Length, i -> stops[i].X < x)

  internal func CaretX(index int32, affinity int32) float32 {
    let p = Math.Clamp(index, 0, up.Length - 1)
    let d = affinity == int32(TextAffinity.Upstream) ? pick(up[p], down[p]) : pick(down[p], up[p])
    if !Single.IsNaN(d) { return d }
    for dist in 1 ... up.Length {
      let lx = p - dist >= 0 ? pick(down[p - dist], up[p - dist]) : Single.NaN
      if !Single.IsNaN(lx) { return lx }
      let rx = p + dist < up.Length ? pick(up[p + dist], down[p + dist]) : Single.NaN
      if !Single.IsNaN(rx) { return rx }
    }
    return 0.0F
  }

  internal func HitTest(x float32, inside bool = false) TextHit {
    if stops.Length == 0 { return TextHit(0, int32(TextAffinity.Downstream)) }
    if !Single.IsFinite(x) { return stops[0].Hit() }
    if inside {
      for b in boxes { if x >= b.X0 && x < b.X1 { return TextHit(b.LogicalStart, int32(TextAffinity.Upstream)) } }
    }
    let u = lbX(x)
    if u == 0 { return stops[0].Hit() }
    let t = u == stops.Length || MathF.Abs(stops[u - 1].X - x) <= MathF.Abs(stops[u].X - x)
      ? lbX(stops[u - 1].X) : u
    return stops[t].Hit()
  }

  internal func Move(index int32, affinity int32, delta int32) TextHit ->
    stops.Length == 0 || delta == 0 ? TextHit(index, affinity)
      : stops[Math.Clamp(findStop(index, affinity) + Math.Sign(delta), 0, stops.Length - 1)].Hit()

  internal func LineEdge(end bool) TextHit ->
    end ? TextHit(up.Length - 1, int32(TextAffinity.Upstream)) : TextHit(0, int32(TextAffinity.Downstream))

  internal func Collapse(index int32, affinity int32, anchorIdx int32, anchorAff int32, delta int32) TextHit {
    let segs = SelectionRects(index, anchorIdx)
    if segs.Length != 0 { return HitTest(delta < 0 ? segs[0] : segs[segs.Length - 1]) }
    let (c, a) = (CaretX(index, affinity), CaretX(anchorIdx, anchorAff))
    return (delta < 0 ? c <= a : c >= a) ? TextHit(index, affinity) : TextHit(anchorIdx, anchorAff)
  }

  internal func SelectionRects(start int32, end int32) []float32 {
    if !clampRange(start, end, out var from, out var to) { return []float32{} }
    lock (this) {
      if from == selStart && to == selEnd { return selRects }
      traverseSelection(from, to, 0, stackalloc[0]float32, out var req)
      let res = req == 0 ? []float32{} : [req * 2]float32
      if req != 0 { traverseSelection(from, to, 0, Span[float32](res), out _) }
      selStart = from
      selEnd = to
      selRects = res
      return res
    }
  }

  internal func SelectionRectCount(start int32, end int32) int32 {
    if !clampRange(start, end, out var from, out var to) { return 0 }
    traverseSelection(from, to, 0, stackalloc[0]float32, out var req)
    return req
  }

  internal func CopySelectionRects(start int32, end int32, rectOffset int32, dest Span[float32]) int32 ->
    !clampRange(start, end, out var from, out var to) || dest.Length < 2 ? 0
      : traverseSelection(from, to, rectOffset, dest, out _)

  private func traverseSelection(start int32, end int32, rectOff int32,
    dest Span[float32], out req int32) int32 {
    var (count, written, x0, x1) = (0, 0, Single.NaN, 0.0F)
    for i in 0 ... boxes.Length + 1 {
      let flush = i == boxes.Length
      if !flush {
        let b = boxes[i]
        if b.LogicalStart >= end || b.LogicalEnd <= start || b.X1 <= b.X0 { continue }
        if !Single.IsNaN(x0) && b.X0 <= x1 + 0.01F {
          x1 = MathF.Max(x1, b.X1)
          continue
        }
      }
      if !Single.IsNaN(x0) {
        if count >= rectOff && written + 1 < dest.Length {
          dest[written] = x0
          dest[written + 1] = x1
          written += 2
        }
        count++
      }
      if !flush {
        x0 = boxes[i].X0
        x1 = boxes[i].X1
      }
    }
    req = count
    return written
  }

  private func clampRange(start int32, end int32, out from int32, out to int32) bool {
    from = Math.Clamp(Math.Min(start, end), 0, up.Length - 1)
    to = Math.Clamp(Math.Max(start, end), 0, up.Length - 1)
    return from != to
  }

  private func findStop(index int32, affinity int32) int32 {
    var fb = -1
    for i in 0 ... stops.Length {
      if stops[i].Index != index { continue }
      if stops[i].Affinity == affinity { return i }
      if fb < 0 { fb = i }
    }
    if fb >= 0 { return fb }
    let x = CaretX(index, affinity)
    var best = 0
    for i in 1 ... stops.Length {
      if MathF.Abs(stops[i].X - x) < MathF.Abs(stops[best].X - x) { best = i }
    }
    return best
  }
}

internal class TextGeometryQueries {
  shared {
    internal func Prepare(n Node) {
      if n.Kind == NodeKind.Text { let _ = TextLayouts.For(n, BoxGeometry.ContentWidth(n)) }
      else if n.Kind == NodeKind.Entry {
        entryCaretRect(n, TextPosition{ Offset: 0, Affinity: TextAffinity.Downstream }, out _)
      } else if n.Kind == NodeKind.Editor { TextEditorLayouts.PrepareCurrentGeometry(n) }
    }

    internal func PositionAt(n Node, point Point, space TextCoordinateSpace,
      out position TextPosition) bool {
      position = TextPosition{}
      guard let local = toElementPoint(n, point, space) else { return false }
      if n.Kind == NodeKind.Text { return staticPosAt(n, local, out position) }
      if n.Kind == NodeKind.Editor {
        return TextEditorLayouts.TryHitTestForGeometry(n, float32(local.X), float32(local.Y), out position)
      }
      if n.Kind != NodeKind.Entry { return false }
      guard let s = entryShape(n) else { return false }
      entryBox(n, s, out var x, out _, out _)
      let hit = s.HitTest(float32(local.X) - x)
      position = TextPosition{ Offset: entrySourceOffset(n.EntryShape!!, hit.Index),
        Affinity: TextAffinity(hit.Affinity) }
      return true
    }

    internal func CaretRect(n Node, position TextPosition, space TextCoordinateSpace,
      out rect ElementRect) bool {
      rect = ElementRect{}
      if !validSpace(space) || (position.Affinity != TextAffinity.Upstream
        && position.Affinity != TextAffinity.Downstream) { return false }
      var local Rect
      let ok = switch n.Kind {
        case NodeKind.Text: staticCaretRect(n, position, out local)
        case NodeKind.Entry: entryCaretRect(n, position, out local)
        case NodeKind.Editor: TextEditorLayouts.TryCaretRectForGeometry(n, position, out local)
        default: false
      }
      return ok && convertRect(n, local, space, out rect)
    }

    internal func CopyRangeRects(n Node, r TextRange, space TextCoordinateSpace,
      dest Span[ElementRect], out required int32) bool {
      required = 0
      if !validSpace(space) || r.Start < 0 || r.Length < 0 || (space == TextCoordinateSpace.Window
        && !TransformGeometry.NodeToWindow(n, n.Rect.X, n.Rect.Y).Valid) { return false }
      let vals = stackalloc[64]float32
      if n.Kind == NodeKind.Text { return copyStaticRange(n, r, space, vals, dest, ref required) }
      if n.Kind == NodeKind.Editor { return copyEditorRange(n, r, space, vals, dest, ref required) }
      if n.Kind != NodeKind.Entry || !validRange(r, n.Buffer.Length) { return false }
      guard let sh = entryShape(n) else { return false }
      entryBox(n, sh, out var x, out var top, out var h)
      return copyShape(n, sh, entryDisplayOffset(n.EntryShape!!, r.Start, TextAffinity.Downstream),
        entryDisplayOffset(n.EntryShape!!, r.Start + r.Length, TextAffinity.Upstream),
        x, top, h, space, vals, dest, ref required)
    }
  }
}

private func entryShape(n Node) ShapedText? ->
  n.EntryShape != nil && n.EntryShape!!.Matches(n) ? n.EntryShape!!.Shape : nil

private func layoutOf(n Node) TextLayout? ->
  TextLayouts.CurrentForGeometry(n)
    ?? (n.TextLayout == nil ? nil : TextLayouts.For(n, BoxGeometry.ContentWidth(n, true)))

private func contentDelta(n Node, out dx float32, out dy float32) {
  let sx = n.Kind == NodeKind.Entry ? n.EditScrollX
    : n.Kind == NodeKind.Editor ? TextEditorLayouts.ScrollPoint(n).X : 0.0F
  let sy = n.Kind == NodeKind.Editor ? TextEditorLayouts.ScrollPoint(n).Y : 0.0F
  dx = TextContentX(n) - sx
  dy = TextContentY(n) - sy
}

private func lineBounds(n Node, layout TextLayout, idx int32, out y float32, out h float32) {
  if let rich = layout.Rich {
    y = 0.0F
    for i in 0 ... idx { y += rich.Lines[i].Height }
    h = rich.Lines[idx].Height
    return
  }
  h = TextLayouts.resolvedLineHeight(n)
  y = float32(idx) * h
}

private func staticPosAt(n Node, local Point, out pos TextPosition) bool {
  pos = TextPosition{}
  guard let layout = layoutOf(n) && layout.Lines.Count != 0 else { return false }
  let relY = float32(local.Y) - TextContentY(n)
  var idx = -1
  if let rich = layout.Rich {
    var y = 0.0F
    idx = 0
    while idx + 1 < rich.Lines.Count && relY >= y + rich.Lines[idx].Height {
      y += rich.Lines[idx].Height
      idx++
    }
  } else {
    let lh = TextLayouts.resolvedLineHeight(n)
    if lh > 0.0F { idx = Math.Clamp(int32(relY / lh), 0, layout.Lines.Count - 1) }
  }
  if idx < 0 { return false }
  let line = layout.Lines[idx]
  let x = float32(local.X) - TextContentX(n) - TextLayouts.lineOffset(n, line, BoxGeometry.ContentWidth(n))
  var hit TextHit
  if let shape = line.Shape { hit = shape.HitTest(x) }
  else if let rich = layout.Rich {
    let runs = rich.Lines[idx].Runs
    if runs.Count == 0 {
      pos = TextPosition{ Offset: line.DisplayStart, Affinity: TextAffinity.Downstream }
      return true
    }
    hit = TextHitTestRuns(runs, line.DisplayStart, x)
  } else { return false }
  let atEnd = line.VisibleEnd < line.DisplayEnd && hit.Index >= line.VisibleEnd - line.DisplayStart
  pos = TextPosition{ Offset: atEnd ? line.VisibleEnd : Math.Min(line.DisplayStart + hit.Index,
    line.VisibleEnd), Affinity: atEnd ? TextAffinity.Upstream : TextAffinity(hit.Affinity) }
  return true
}

private func entryBox(n Node, s ShapedText, out x float32, out top float32, out h float32) {
  h = s.Descent - s.Ascent
  top = TextContentY(n) + (BoxGeometry.ContentHeight(n) - h) * 0.5F
  x = TextContentX(n) + TextLayouts.lineOffset(n, s.Width, s.RightToLeft, BoxGeometry.ContentWidth(n))
    - n.EditScrollX
}

private func staticCaretRect(n Node, pos TextPosition, out rect Rect) bool {
  rect = Rect{}
  if pos.Offset < 0 || pos.Offset > n.Content.Length { return false }
  guard let layout = layoutOf(n) else { return false }
  var disp = pos.Offset
  if disp > 0 && disp < n.Content.Length && n.Content[disp] == 10 && n.Content[disp - 1] == 13 { disp-- }
  var li = -1
  for i in 0 ... layout.Lines.Count {
    let l = layout.Lines[i]
    if disp < l.DisplayStart || disp > l.DisplayEnd { continue }
    li = i
    if (disp > l.DisplayStart && disp < l.DisplayEnd)
      || (disp == l.DisplayStart && pos.Affinity == TextAffinity.Downstream)
      || (disp == l.DisplayEnd && pos.Affinity == TextAffinity.Upstream) { break }
  }
  if li < 0 { return false }
  let line = layout.Lines[li]
  let loc = disp - line.DisplayStart
  if disp > line.VisibleEnd || loc < 0 || loc > line.Content.Length { return false }
  var cx = 0.0F
  if let s = line.Shape { cx = s.CaretX(loc, int32(pos.Affinity)) }
  else if let rich = layout.Rich {
    if !TextCaretXInRuns(rich.Lines[li].Runs, disp, int32(pos.Affinity), out cx) && line.Content.Length != 0 {
      return false
    }
  } else { return false }
  lineBounds(n, layout, li, out var ly, out var h)
  rect = Rect{ X: TextContentX(n) + TextLayouts.lineOffset(n, line, BoxGeometry.ContentWidth(n)) + cx,
    Y: TextContentY(n) + ly, W: 1.5F, H: h }
  return true
}

private func entryCaretRect(n Node, pos TextPosition, out rect Rect) bool {
  rect = Rect{}
  if pos.Offset < 0 || pos.Offset > n.Buffer.Length { return false }
  guard let s = entryShape(n) else { return false }
  entryBox(n, s, out var x, out var top, out var h)
  rect = Rect{ X: x + s.CaretX(entryDisplayOffset(n.EntryShape!!, pos.Offset, pos.Affinity),
    int32(pos.Affinity)), Y: top, W: 1.5F, H: h }
  return true
}

private func copyShape(n Node, s ShapedText, a int32, b int32, bx float32, by float32, h float32,
  sp TextCoordinateSpace, vals Span[float32], dest Span[ElementRect], ref req int32) bool {
  var off = 0
  while true {
    let got = s.CopySelectionRects(a, b, off, vals)
    if got == 0 { return true }
    if !appendChunk(n, vals, got, bx, by, h, sp, dest, ref req) { return false }
    off += got / 2
  }
}

private func appendChunk(n Node, vals Span[float32], got int32, bx float32, by float32, h float32,
  sp TextCoordinateSpace, dest Span[ElementRect], ref req int32) bool {
  var v = 0
  while v + 1 < got {
    if !convertRect(n, Rect{ X: bx + vals[v], Y: by, W: vals[v + 1] - vals[v], H: h }, sp, out var r) {
      req = 0
      return false
    }
    if req < dest.Length { dest[req] = r }
    req++
    v += 2
  }
  return true
}

private func copyStaticRange(n Node, r TextRange, sp TextCoordinateSpace, vals Span[float32],
  dest Span[ElementRect], ref req int32) bool {
  if !validRange(r, n.Content.Length) { return false }
  guard let layout = layoutOf(n) else { return false }
  let cw = BoxGeometry.ContentWidth(n)
  for i in 0 ... layout.Lines.Count {
    let line = layout.Lines[i]
    let ls = Math.Max(r.Start, line.DisplayStart)
    let le = Math.Min(Math.Min(r.Start + r.Length, line.VisibleEnd), line.DisplayStart + line.Content.Length)
    if le <= ls { continue }
    lineBounds(n, layout, i, out var ly, out var h)
    let lx = TextContentX(n) + TextLayouts.lineOffset(n, line, cw)
    if let sh = line.Shape {
      if !copyShape(n, sh, ls - line.DisplayStart, le - line.DisplayStart, lx, TextContentY(n) + ly, h,
        sp, vals, dest, ref req) { return false }
    } else if let rich = layout.Rich {
      for run in rich.Lines[i].Runs {
        guard let rs = run.Shape else { continue }
        let (ss, se) = (Math.Max(ls, run.DisplayStart), Math.Min(le, run.DisplayStart + run.DisplayLength))
        if se > ss && !copyShape(n, rs, ss - run.DisplayStart, se - run.DisplayStart,
          lx + run.X, TextContentY(n) + ly, h, sp, vals, dest, ref req) { return false }
      }
    }
  }
  return true
}

private func copyEditorRange(n Node, r TextRange, sp TextCoordinateSpace, vals Span[float32],
  dest Span[ElementRect], ref req int32) bool {
  if n.EditorState == nil || !validRange(r, n.EditorState!!.Document.Length) { return false }
  guard let layout = TextEditorLayouts.CurrentForGeometry(n) else { return false }
  let (sc, cw) = (TextEditorLayouts.ScrollPoint(n), BoxGeometry.ContentWidth(n))
  for line in layout.Lines {
    let (ls, le) = (Math.Max(r.Start, line.SourceStart), Math.Min(r.Start + r.Length, line.SourceEnd))
    if le <= ls || line.Shape == nil { continue }
    let ds = TextEditorLayouts.DisplayOffsetForSource(line.Paragraph, ls, TextAffinity.Downstream)
    let de = TextEditorLayouts.DisplayOffsetForSource(line.Paragraph, le, TextAffinity.Upstream)
    let x = TextContentX(n) + TextEditorLayouts.editorLineOffset(n, line, cw) - sc.X
    var off = 0
    while true {
      let got = TextEditorLayouts.CopySelectionRectsForGeometry(line, ds - line.DisplayStart,
        de - line.DisplayStart, off, vals, out _)
      if got == 0 { break }
      if !appendChunk(n, vals, got, x, TextContentY(n) + line.Top - sc.Y, line.Height, sp, dest, ref req) {
        return false
      }
      off += got / 2
    }
  }
  return true
}

private func toElementPoint(n Node, p Point, sp TextCoordinateSpace) Point? {
  if !validSpace(sp) || !motionFinite(p.X) || !motionFinite(p.Y) { return nil }
  if sp == TextCoordinateSpace.Element { return p }
  if sp == TextCoordinateSpace.Content {
    contentDelta(n, out var dx, out var dy)
    return Point{ X: p.X + float64(dx), Y: p.Y + float64(dy) }
  }
  let m = TransformGeometry.WindowToNode(n, float32(p.X), float32(p.Y))
  return m.Valid ? Point{ X: float64(m.X - n.Rect.X), Y: float64(m.Y - n.Rect.Y) } : nil
}

private func convertRect(n Node, raw Rect, sp TextCoordinateSpace, out rect ElementRect) bool {
  if sp == TextCoordinateSpace.Window {
    return tryNodeWindowBounds(n, n.Rect.X + raw.X, n.Rect.Y + raw.Y, raw.W, raw.H, out rect)
  }
  var (dx, dy) = (0.0F, 0.0F)
  if sp == TextCoordinateSpace.Content { contentDelta(n, out dx, out dy) }
  rect = ElementRect{ X: float64(raw.X - dx), Y: float64(raw.Y - dy),
    Width: float64(raw.W), Height: float64(raw.H) }
  return true
}

private func validSpace(s TextCoordinateSpace) bool ->
  s == TextCoordinateSpace.Element || s == TextCoordinateSpace.Content || s == TextCoordinateSpace.Window

private func validRange(v TextRange, len int32) bool ->
  v.Start >= 0 && v.Start <= len && v.Length >= 0 && v.Length <= len - v.Start
