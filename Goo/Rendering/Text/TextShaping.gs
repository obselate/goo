package Goo

import System
import System.Collections.Generic
import System.Diagnostics
import System.Text
import System.Threading.Tasks

private data struct FontSel(Family string, Path string?, Registration FontRegistration?,
  FaceIndex uint32 = 0u) { }
private data struct FaceKey(Families string, Weight int32, Italic bool, RegistryGeneration uint64) { }
internal data struct TextSubShapeSpec(Families string, Size float32, Weight int32, Italic bool,
  LetterSpacing float32, Direction int32, Language string) { }
internal data struct TextCacheStats(Bytes int64, Entries int32, Hits int64, Misses int64,
  Evictions int64) { }
private data struct RunKey(FaceId uint64, Direction uint32, Script uint32, Language string,
  Text string) { }
private data struct RunEntry(Key RunKey, Glyphs []VulkanTextGlyph, ByteSize int64) { }

internal struct TextShapeContext {
  internal var Paragraph string
  internal var LineStart int32
  internal var Spec TextSubShapeSpec
  internal var Primary TypefaceLease
  internal var Scratch UnicodeTextAnalysisScratchScope
  internal var ScriptRuns List[UnicodeScriptRun]
  internal var Fallbacks List[TypefaceLease]?
  internal var LineRuns List[ShapedRun]?
  internal var ParagraphRuns List[ParagraphShapedRun]?
  internal var BoundaryFlags []?uint8
  internal var Clusters []?ParagraphCluster
  internal var Cursor float32
  internal var Ascent float32
  internal var Descent float32
  internal var HasCluster bool
}

private func shapeUncached(paragraph string, start int32, len int32, spec TextSubShapeSpec,
  res BidiResolution?, out width float32, measureOnly bool = false) ShapedText? {
  ArgumentNullException.ThrowIfNull(paragraph)
  if start < 0 || len < 0 || start > paragraph.Length - len {
    throw ArgumentOutOfRangeException(start < 0 ? "start" : "length")
  }
  if spec.Direction < 0 || spec.Direction > TextShaping.DirectionRtl {
    throw ArgumentOutOfRangeException("direction")
  }
  width = 0.0F
  using let primary = TextShaping.ResolveCachedPrimary(spec.Families, spec.Weight, spec.Italic)
  let m = TextShaping.MetricsFor(primary.Provider.Metrics, spec.Size)
  if len == 0 {
    return measureOnly ? nil : ShapedText("", List[ShapedRun](), 0.0F, m.Ascent, m.Descent,
      spec.Direction == TextShaping.DirectionRtl)
  }
  let runs List[ShapedRun]? = measureOnly ? nil : List[ShapedRun]()
  let owner = TextShaping.AnalysisScratch()
  let scratch = owner.Rent(len)
  try {
    var ctx = TextShapeContext{
      Paragraph: paragraph, LineStart: start, Spec: spec, Primary: primary, Scratch: scratch,
      ScriptRuns: TextShaping.ScriptRunsFor(paragraph, owner), LineRuns: runs,
      Ascent: m.Ascent, Descent: m.Descent,
    }
    TextShaping.ShapeRange(ref ctx, start, len, spec.Direction, res, out var rtl, out _)
    width = ctx.Cursor
    return runs != nil ? ShapedText(paragraph.Substring(start, len), runs,
      width, ctx.Ascent, ctx.Descent, rtl) : nil
  } catch (error Exception) {
    if let list = runs { for r in list { r.Dispose() } }
    rethrow
  } finally { owner.Return(scratch) }
}

private func shapeDirRange(ref ctx TextShapeContext, rStart int32, rLen int32, rtl bool) {
  let rEnd = rStart + rLen
  let runs = ctx.ScriptRuns
  let lo = TextLowerBound(runs.Count, i -> runs[i].Start + runs[i].Length <= rStart)
  var last = lo
  while last < runs.Count && runs[last].Start < rEnd { last++ }
  for k in 0 ... last - lo {
    let sr = runs[rtl ? last - 1 - k : lo + k]
    let s = Math.Max(sr.Start, rStart)
    let len = Math.Min(sr.Start + sr.Length, rEnd) - s
    if len <= 0 { continue }
    let cached = shapeRun(ctx.Paragraph, s, len, ctx.Primary, rtl ? 5u : 4u, sr.Script,
      ctx.Spec.Language, out var glyphs, out var count)
    if !hasMissing(ctx.Paragraph, s, len, glyphs, count) {
      emitLeaf(ref ctx, s, len, rtl, sr.Script, ctx.Primary, glyphs, count)
    } else {
      handleFallback(ref ctx, s, len, rtl, sr.Script,
        cached ? glyphs : copyGlyphs(glyphs, count), count)
    }
  }
}

private func handleFallback(ref ctx TextShapeContext, tStart int32, tLen int32, rtl bool,
  script uint32, pGlyphs []VulkanTextGlyph, count int32) {
  let dir = rtl ? 5u : 4u
  let cands = ctx.Fallbacks ?? populateFallbacks(ctx.Spec, ctx.Primary)
  ctx.Fallbacks = cands
  let boundsList = UnicodeGraphemes.Starts(ctx.Paragraph.Substring(tStart, tLen),
    ctx.Scratch.BeginGraphemeScalars(tLen), ctx.Scratch.BeginGlyphStarts(tLen))
  let n = boundsList.Count
  let bounds = [n]int32
  for i in 0 ... n { bounds[i] = boundsList[i] }
  let sel = [n]int32
  for i in 0 ... count {
    let s = int32(pGlyphs[i].Cluster)
    if pGlyphs[i].GlyphId != 0u || s < 0 || s >= tLen { continue }
    var e = tLen
    for k in 0 ... count {
      let c = int32(pGlyphs[k].Cluster)
      if c > s && c < e { e = c }
    }
    for b in 0 ... n { if (b + 1 < n ? bounds[b + 1] : tLen) > s && bounds[b] < e { sel[b] = -1 } }
  }
  for i in 0 ... n {
    if sel[i] >= 0 { continue }
    sel[i] = 0
    let s = bounds[i]
    let len = (i + 1 < n ? bounds[i + 1] : tLen) - s
    let one = Rune.DecodeFromUtf16(ctx.Paragraph.AsSpan(tStart + s, len), out var rune, out var cons)
      == System.Buffers.OperationStatus.Done && cons == len
    if one && rune.Value < 0x20 { continue }
    for c in 1 ... cands.Count {
      if one ? cands[c].Provider.TryGetNominalGlyph(uint32(rune.Value), out var g) && g != 0u
        : shapeUsable(ctx.Paragraph, tStart + s, len, cands[c].Provider, dir, script, ctx.Spec.Language) {
        sel[i] = c
        break
      }
    }
    if sel[i] == 0 && cands.Count < 32 {
      if let plat = SystemFontResolvers.ActivePlatformResolver() {
        if let matched = plat.MatchFallback(ctx.Paragraph.AsSpan(tStart + s, len),
          ctx.Spec.Families, ctx.Spec.Weight, ctx.Spec.Italic, ctx.Spec.Language) {
          var existing = -1
          for c in 0 ... cands.Count {
            if cands[c].Resource.Path == matched.Path && cands[c].Resource.FaceIndex == matched.FaceIndex {
              existing = c
              break
            }
          }
          if existing > 0 {
            if one ? cands[existing].Provider.TryGetNominalGlyph(uint32(rune.Value), out var g) && g != 0u
              : shapeUsable(ctx.Paragraph, tStart + s, len, cands[existing].Provider, dir, script, ctx.Spec.Language) {
              sel[i] = existing
            }
          } else if existing < 0 {
            try {
              let lease = TextShaping.ResolveCachedPath(matched.Path, matched.FaceIndex, ctx.Spec.Weight)
              if one ? lease.Provider.TryGetNominalGlyph(uint32(rune.Value), out var g) && g != 0u
                : shapeUsable(ctx.Paragraph, tStart + s, len, lease.Provider, dir, script, ctx.Spec.Language) {
                sel[i] = cands.Count
                cands.Add(lease)
              } else { lease.Dispose() }
            } catch (_ Exception) { }
          }
        }
      }
    }
  }
  var idx = rtl ? n : 0
  while rtl ? idx > 0 : idx < n {
    let pick = sel[rtl ? idx - 1 : idx]
    var s = rtl ? idx - 1 : idx
    var e = rtl ? idx : idx + 1
    while rtl && s > 0 && sel[s - 1] == pick { s-- }
    while !rtl && e < n && sel[e] == pick { e++ }
    idx = rtl ? s : e
    let gs = bounds[s]
    let len = (e < n ? bounds[e] : tLen) - gs
    let _ = shapeRun(ctx.Paragraph, tStart + gs, len, cands[pick], dir, script, ctx.Spec.Language,
      out var glyphs, out var gc)
    emitLeaf(ref ctx, tStart + gs, len, rtl, script, cands[pick], glyphs, gc)
  }
}

private func shapeUsable(p string, off int32, len int32, prov VulkanTextProvider, dir uint32,
  sc uint32, lang string) bool {
  let ws = shapeSlice(p, off, len, prov, dir, sc, lang, out var n)
  return n != 0 && !hasMissing(p, off, len, ws.GlyphBuffer, n)
}

private func copyGlyphs(src []VulkanTextGlyph, count int32) []VulkanTextGlyph {
  let dst = [count]VulkanTextGlyph
  if count != 0 { Array.Copy(src, dst, count) }
  return dst
}

private func emitLeaf(ref ctx TextShapeContext, rStart int32, rLen int32, rtl bool, script uint32,
  selected TypefaceLease, src []VulkanTextGlyph, count int32) {
  if count == 0 { return }
  let isPara = ctx.ParagraphRuns != nil
  let alloc = isPara || ctx.LineRuns != nil
  let factor = ctx.Spec.Size / 65536.0F
  let spacing = ctx.Spec.LetterSpacing
  var bounds List[int32]?
  var sliceText string?
  if !isPara && spacing != 0.0F {
    sliceText = ctx.Paragraph.Substring(rStart, rLen)
    bounds = UnicodeGraphemes.Starts(sliceText, ctx.Scratch.BeginGraphemeScalars(rLen),
      ctx.Scratch.BeginGlyphStarts(rLen))
  }
  let glyphs []?uint32 = alloc ? [count]uint32 : nil
  let points []?TextPoint = alloc ? [count]TextPoint : nil
  let clusters []?uint32 = alloc ? [count]uint32 : nil
  let penX []?float32 = isPara ? [count]float32 : nil
  let penEndX []?float32 = isPara && spacing != 0.0F ? [count]float32 : nil
  let baseX = isPara ? 0.0F : ctx.Cursor
  var cons = !isPara && ctx.HasCluster && spacing != 0.0F
    && bounds!!.BinarySearch(int32(src[0].Cluster)) >= 0 ? spacing : 0.0F
  for i in 0 ... count {
    let g = src[i]
    if i > 0 && g.Cluster != src[i - 1].Cluster && spacing != 0.0F && (isPara
      ? (ctx.BoundaryFlags!![rStart + int32(g.Cluster)] & ShapedParagraph.GraphemeStartBit) != uint8(0)
      : bounds!!.BinarySearch(int32(g.Cluster)) >= 0) { cons += spacing }
    if let px = penX { px[i] = cons }
    if alloc {
      glyphs!![i] = g.GlyphId
      clusters!![i] = g.Cluster
      points!![i] = TextPoint(baseX + cons + float32(g.XOffset) * factor, float32(g.YOffset) * factor)
    }
    cons += MathF.Abs(float32(g.XAdvance) * factor)
    if let pe = penEndX { pe[i] = cons }
  }
  if alloc {
    let m = TextShaping.MetricsFor(selected.Provider.Metrics, ctx.Spec.Size)
    if isPara {
      ShapedParagraph.RecordClusters(rStart, rLen, count, src, factor, spacing, ctx.Clusters!!)
      ctx.ParagraphRuns!!.Add(ParagraphShapedRun(rStart, rStart + rLen, script, rtl, selected.Family,
        spacing, cons, m.Ascent, m.Descent, glyphs!!, clusters!!, points!!, penX!!, penEndX,
        selected.Duplicate()))
      return
    }
    ctx.Ascent = MathF.Min(ctx.Ascent, m.Ascent)
    ctx.Descent = MathF.Max(ctx.Descent, m.Descent)
    ctx.LineRuns!!.Add(ShapedRun(sliceText ?? ctx.Paragraph.Substring(rStart, rLen), selected.Family,
      glyphs!!, points!!, clusters!!, rStart - ctx.LineStart, rtl,
      rtl ? baseX + cons : baseX, rtl ? baseX : baseX + cons, selected.Duplicate()))
  }
  ctx.Cursor += cons
  ctx.HasCluster = true
}

private func touchCache(node LinkedListNode[RunEntry],
  out glyphs []VulkanTextGlyph, out count int32) bool {
  if !Object.ReferenceEquals(TextShaping.runCacheList.First, node) {
    TextShaping.runCacheList.Remove(node)
    TextShaping.runCacheList.AddFirst(node)
  }
  glyphs = node.Value.Glyphs
  count = glyphs.Length
  return true
}

private func shapeRun(p string, off int32, len int32, lease TypefaceLease, dir uint32,
  script uint32, lang string, out glyphs []VulkanTextGlyph, out count int32) bool {
  if len <= 0 || len > 512 || !(off == 0 || Char.IsWhiteSpace(p[off - 1]))
    || !(off + len == p.Length || Char.IsWhiteSpace(p[off + len])) {
    glyphs = shapeSlice(p, off, len, lease.Provider, dir, script, lang, out count).GlyphBuffer
    return false
  }
  let key = RunKey(lease.Resource.Id, dir, script, lang ?? "",
    off == 0 && len == p.Length ? p : p.Substring(off, len))
  lock (TextShaping.runCacheLock) {
    if TextShaping.runCacheMap.TryGetValue(key, out var ex) {
      TextShaping.runCacheHits++
      return touchCache(ex, out glyphs, out count)
    }
    TextShaping.runCacheMisses++
  }
  let ws = shapeSlice(p, off, len, lease.Provider, dir, script, lang, out count)
  glyphs = copyGlyphs(ws.GlyphBuffer, count)
  let bytes = 96L + int64(len) * 2L + int64(count) * 28L
  if bytes > TextShaping.RunCacheBudget / 2L { return true }
  lock (TextShaping.runCacheLock) {
    if TextShaping.runCacheMap.TryGetValue(key, out var ex) {
      return touchCache(ex, out glyphs, out count)
    }
    while TextShaping.runCacheBytes + bytes > TextShaping.RunCacheBudget && TextShaping.runCacheList.Last != nil {
      let old = TextShaping.runCacheList.Last!!
      TextShaping.runCacheList.RemoveLast()
      TextShaping.runCacheMap.Remove(old.Value.Key)
      TextShaping.runCacheBytes -= old.Value.ByteSize
      TextShaping.runCacheEvictions++
    }
    TextShaping.runCacheMap.Add(key, TextShaping.runCacheList.AddFirst(RunEntry(key, glyphs, bytes)))
    TextShaping.runCacheBytes += bytes
    return true
  }
}

private func shapeSlice(p string, off int32, len int32, provider VulkanTextProvider, dir uint32,
  script uint32, lang string, out count int32) VulkanTextShapingWorkspace {
  if FrameRecorder.Current != nil { FrameWorkCounters.ShapeCalls++ }
  let opt = VulkanTextShapingOptions{ Direction: dir, Script: script, Language: lang == "" ? nil : lang }
  var ws = TextShaping.GetWorkspace(0)
  var res = provider.ShapeInto(p, off, len, opt, ws)
  if res.Status == VulkanTextProviderAbi.CapacityExceeded {
    ws = TextShaping.GetWorkspace(res.Required)
    res = provider.ShapeInto(p, off, len, opt, ws)
  }
  if res.Status != VulkanTextProviderAbi.Success || res.Count < 0 || res.Count != ws.GlyphCount {
    throw InvalidOperationException("Vulkan text shaping failed")
  }
  count = res.Count
  return ws
}

private func hasMissing(p string, off int32, len int32, src []VulkanTextGlyph, count int32) bool {
  for i in 0 ... count {
    if src[i].GlyphId != 0u { continue }
    let c = int32(src[i].Cluster)
    if c >= 0 && c < len && p[off + c] < '\u0020' && (c + 1 >= len || p[off + c + 1] < '\u0080') { continue }
    return true
  }
  return false
}

private func tryLeaseLocked(key FaceKey) TypefaceLease? {
  if TextShaping.primaryFaces.TryGetValue(key, out var cached) { return cached.Lease() }
  if TextShaping.liveFaces.TryGetValue(key, out var weak) && weak.TryGetTarget(out var live) {
    if let lease = live.TryLease() { return lease }
    TextShaping.liveFaces.Remove(key)
  }
  return nil
}

private func createResource(sel FontSel, weight int32) TypefaceResource {
  if let reg = sel.Registration {
    return TypefaceResource(sel.Family, reg.Bytes, reg.FaceIndex, reg.Variations, reg.SourceId, weight)
  }
  guard let path = sel.Path else { throw InvalidOperationException("System font selection has no path") }
  let rec = FrameRecorder.Current
  let start = rec != nil ? Stopwatch.GetTimestamp() : 0L
  var bytes FontData
  try { bytes = FontData.FromPath(path) } catch (error Exception) {
    rec?.ResourceDuration(FrameResourceKind.Font, 0uL, "font.read", start, result: -1)
    rethrow
  }
  if let r = rec {
    let id = r.ManagedResource(bytes)
    r.Resource(FrameResourceKind.Font, id, VulkanDiagnosticEventIds.ResourceCreate,
      "font.mapping", name: path, bytes: uint64(bytes.Length))
    r.ResourceDuration(FrameResourceKind.Font, id, "font.read", start,
      bytes: uint64(bytes.Length), end: Stopwatch.GetTimestamp())
  }
  return TypefaceResource(sel.Family, bytes, sel.FaceIndex, nil, 0uL, weight)
}

private func populateFallbacks(spec TextSubShapeSpec, primary TypefaceLease) List[TypefaceLease] {
  let res = List[TypefaceLease]()
  res.Add(primary.Duplicate())
  let seen = HashSet[string](StringComparer.Ordinal)
  seen.Add(primary.Family.Trim().ToLowerInvariant())
  if let p = primary.Resource.Path { seen.Add("\0" + p) }
  for name in splitFamilies(spec.Families) { tryAppendFb(name, spec.Weight, spec.Italic, seen, res) }
  if SystemFontResolvers.ActivePlatformResolver() != nil { return res }
  let sys = OperatingSystem.IsWindows()
    ? []string{"Yu Gothic", "Malgun Gothic", "Microsoft YaHei", "Microsoft JhengHei",
      "MS Gothic", "Segoe UI Emoji"}
    : OperatingSystem.IsMacOS()
      ? []string{"Hiragino Sans", "Apple SD Gothic Neo", "PingFang", "STHeiti", "Apple Color Emoji"}
      : []string{"Noto Sans CJK", "Noto Sans JP", "Noto Sans KR", "Noto Sans SC", "Noto Sans TC",
        "Droid Sans Fallback", "Noto Color Emoji"}
  for fb in sys {
    let emoji = fb.EndsWith("Emoji", StringComparison.Ordinal)
    tryAppendFb(fb, emoji ? 400 : spec.Weight, !emoji && spec.Italic, seen, res)
  }
  return res
}

private func tryAppendFb(name string, weight int32, italic bool, seen HashSet[string],
  res List[TypefaceLease]) {
  let norm = name.Trim().ToLowerInvariant()
  if res.Count >= 32 || seen.Contains(norm) { return }
  guard let resolved = tryResolveFamily(name, weight, italic) else { return }
  if resolved.Path != nil && seen.Contains("\0" + resolved.Path!!) {
    seen.Add(norm)
    return
  }
  let cand = TextShaping.ResolveCachedPrimary(name, weight, italic)
  if cand.Resource.IsRegistered || cand.Family.Trim().ToLowerInvariant() == norm {
    res.Add(cand)
    seen.Add(norm)
    if let p = cand.Resource.Path { seen.Add("\0" + p) }
  } else { cand.Dispose() }
}

private func tryResolveFamily(name string, weight int32, italic bool) FontSel? {
  if let f = FontRegistry.Resolve(name, weight, italic) { return FontSel(f.Family, nil, f) }
  if let plat = SystemFontResolvers.ActivePlatformResolver() {
    if let matched = plat.Find(name, weight, italic) {
      return FontSel(name, matched.Path, nil, matched.FaceIndex)
    }
  }
  if let sys = SystemFontResolvers.Current().Find(name, weight, italic) {
    return FontSel(name, sys.Path, nil, sys.FaceIndex)
  }
  return nil
}

private func resolvePrimary(families string, weight int32, italic bool) FontSel {
  for name in splitFamilies(families) { if let f = tryResolveFamily(name, weight, italic) { return f } }
  if let f = tryResolveFamily("sans-serif", weight, italic) { return f }
  if let fb = FontRegistry.ResolveFallback() { return FontSel(fb.Family, nil, fb) }
  throw InvalidOperationException("No Vulkan text font file could be resolved")
}

private func splitFamilies(families string) []string ->
  families == nil || families.Trim().Length == 0 ? []string{"sans-serif"}
    : families.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries)

internal partial class TextShaping {
  shared {
    internal const DirectionLtr int32 = 1
    internal const DirectionRtl int32 = 2
    private const FaceCacheBudget int64 = 50331648L
    internal const RunCacheBudget int64 = 6L * 1024L * 1024L
    internal let primaryFaces Dictionary[FaceKey, TypefaceResource] = Dictionary[FaceKey, TypefaceResource]()
    internal let liveFaces Dictionary[FaceKey, WeakReference[TypefaceResource]] =
      Dictionary[FaceKey, WeakReference[TypefaceResource]]()
    private let faceOrder Queue[FaceKey] = Queue[FaceKey]()
    private let primaryFacesLock object = Object()
    internal prop PrimaryFacesLock object { get -> primaryFacesLock }
    private var faceCacheBytes int64
    private var fallbackPreload Task = Task.CompletedTask
    private var pendingPreloads int32
    internal let runCacheLock object = Object()
    internal let runCacheMap Dictionary[RunKey, LinkedListNode[RunEntry]] =
      Dictionary[RunKey, LinkedListNode[RunEntry]]()
    internal let runCacheList LinkedList[RunEntry] = LinkedList[RunEntry]()
    internal var runCacheBytes int64
    internal var runCacheHits int64
    internal var runCacheMisses int64
    internal var runCacheEvictions int64

    @ThreadStatic
    private var shapingWorkspace VulkanTextShapingWorkspace?
    @ThreadStatic
    private var textAnalysisScratch UnicodeTextAnalysisScratch?

    internal func RunShapeCacheStats() TextCacheStats {
      lock (runCacheLock) {
        return TextCacheStats(runCacheBytes, runCacheMap.Count, runCacheHits, runCacheMisses, runCacheEvictions)
      }
    }

    internal func Metrics(families string, size float32, weight int32, italic bool) TextFontMetrics {
      using let lease = ResolveCachedPrimary(families, weight, italic)
      return MetricsFor(lease.Provider.Metrics, size)
    }

    internal func MeasureLineUncached(paragraph string, start int32, length int32, families string,
      size float32, weight int32, italic bool, letterSpacing float32, direction int32,
      language string = "", resolution BidiResolution? = nil) float32 {
      let _ = shapeUncached(paragraph, start, length, TextSubShapeSpec(families, size, weight, italic,
        letterSpacing, direction, language), resolution, out var w, true)
      return w
    }

    internal func Ellipsize(text string, families string, size float32, weight int32, italic bool,
      letterSpacing float32, direction int32, maxWidth float32, out widthLimit float32,
      language string = "", shaped ShapedText? = nil) string {
      let spec = TextSubShapeSpec(families, size, weight, italic, letterSpacing,
        BaseDirection(text, direction), language)
      return TextEllipsizePrefix(text, maxWidth, sub -> {
        let _ = shapeUncached(sub, 0, sub.Length, spec, nil, out var w, true)
        return w
      }, out widthLimit)
    }

    internal func Shape(text string, families string, size float32, weight int32, italic bool,
      letterSpacing float32, direction int32, language string = "") ShapedText ->
      ShapeLine(text, 0, text.Length, families, size, weight, italic, letterSpacing, direction,
        nil, language)

    internal func ShapeLine(paragraph string, start int32, length int32, families string,
      size float32, weight int32, italic bool, letterSpacing float32, direction int32,
      resolution BidiResolution? = nil, language string = "") ShapedText ->
      shapeUncached(paragraph, start, length, TextSubShapeSpec(families, size, weight, italic,
        letterSpacing, direction, language), resolution, out _)!!

    internal func BaseDirection(text string, direction int32) int32 ->
      direction == DirectionLtr || direction == DirectionRtl ? direction
        : ResolveParagraph(text, direction).RightToLeft ? DirectionRtl : DirectionLtr

    internal func ShapeRange(ref ctx TextShapeContext, start int32, len int32, direction int32,
      res BidiResolution?, out rtl bool, out hasBidi bool) {
      try {
        let bidi = res ?? ResolveParagraph(ctx.Paragraph, direction)
        guard let info = bidi.Info else {
          rtl = direction == DirectionRtl
          hasBidi = false
          shapeDirRange(ref ctx, start, len, rtl)
          return
        }
        hasBidi = true
        let end = start + len
        for c in info.Paragraphs {
          if start < c.Range.Start || end > c.Range.End { continue }
          rtl = c.Level.IsRtl()
          for run in info.VisualRuns(c, Unicode.Bidi.TextRange(start, end)).Item2 {
            shapeDirRange(ref ctx, run.Start, run.Length, info.Levels[run.Start].IsRtl())
          }
          return
        }
        throw ArgumentOutOfRangeException("length")
      } finally {
        if let fbs = ctx.Fallbacks { for c in fbs { c.Dispose() } }
        ctx.Fallbacks = nil
      }
    }

    internal func MetricsFor(m VulkanHarfBuzzMetrics, size float32) TextFontMetrics {
      if m.UnitsPerEm == 0u { throw InvalidOperationException("HarfBuzz font UPEM is zero") }
      let s = size / float32(m.UnitsPerEm)
      return TextFontMetrics(-float32(m.Ascender) * s, -float32(m.Descender) * s)
    }

    internal func GetWorkspace(req int32) VulkanTextShapingWorkspace {
      if req < 0 || req > VulkanTextShapingWorkspace.MaxGlyphCapacity {
        throw InvalidOperationException("Vulkan text shaping output exceeds workspace capacity")
      }
      if req > 4096 { return VulkanTextShapingWorkspace(req) }
      if shapingWorkspace == nil || shapingWorkspace!!.GlyphCapacity < req {
        shapingWorkspace = VulkanTextShapingWorkspace(Math.Max(256, req))
      }
      return shapingWorkspace!!
    }

    internal func ScriptRunsFor(p string, owner UnicodeTextAnalysisScratch) List[UnicodeScriptRun] {
      if let runs = owner.ScriptRuns { if Object.ReferenceEquals(owner.ScriptText, p) { return runs } }
      let scratch = owner.Rent(p.Length)
      try {
        owner.ScriptText = p
        owner.ScriptRuns = UnicodeScripts.Resolve(p, scratch)
        return owner.ScriptRuns!!
      } finally { owner.Return(scratch) }
    }

    internal func AnalysisScratch() UnicodeTextAnalysisScratch {
      textAnalysisScratch ??= UnicodeTextAnalysisScratch()
      return textAnalysisScratch!!
    }

    internal func ResolveParagraph(text string, direction int32) BidiResolution {
      ArgumentNullException.ThrowIfNull(text)
      if text.Length == 0 { return direction == DirectionRtl ? BidiResolution.Rtl : BidiResolution.Ltr }
      var need = direction == DirectionRtl
      if !need && !Ascii.IsValid(text.AsSpan()) {
        for rune in text.EnumerateRunes() {
          if rune.Value < 0x0590 { continue }
          need = switch Unicode.Bidi.CharData.BidiClass(rune) {
            case Unicode.Bidi.BidiClass.AL, Unicode.Bidi.BidiClass.AN, Unicode.Bidi.BidiClass.FSI,
              Unicode.Bidi.BidiClass.LRE, Unicode.Bidi.BidiClass.LRI, Unicode.Bidi.BidiClass.LRO,
              Unicode.Bidi.BidiClass.PDF, Unicode.Bidi.BidiClass.PDI, Unicode.Bidi.BidiClass.R,
              Unicode.Bidi.BidiClass.RLE, Unicode.Bidi.BidiClass.RLI, Unicode.Bidi.BidiClass.RLO: true
            case _: false
          }
          if need { break }
        }
      }
      if !need { return BidiResolution.Ltr }
      let lv = direction == DirectionLtr ? Unicode.Bidi.Level.Ltr()
        : direction == DirectionRtl ? Unicode.Bidi.Level.Rtl() : nil
      let info = Unicode.Bidi.BidiInfo.New(text, lv)
      return BidiResolution(info, info.Paragraphs.Count != 0 && info.Paragraphs[0].Level.IsRtl())
    }

    internal func ResolveCachedPrimary(families string, weight int32, italic bool,
      registryGeneration uint64 = 0uL) TypefaceLease {
      let key = FaceKey(families, weight, italic,
        registryGeneration == 0uL ? FontRegistry.Generation : registryGeneration)
      lock (primaryFacesLock) { if let ex = tryLeaseLocked(key) { return ex } }
      let sel = resolvePrimary(families, weight, italic)
      var released List[TypefaceResource]?
      var oversize TypefaceResource?
      var lease TypefaceLease
      lock (primaryFacesLock) {
        if let ex = tryLeaseLocked(key) { return ex }
        for e in liveFaces {
          if !e.Value.TryGetTarget(out var r) || r.IsDisposed { liveFaces.Remove(e.Key) }
        }
        let res = createResource(sel, weight)
        lease = res.Lease()
        if res.HeapByteSize > FaceCacheBudget {
          liveFaces[key] = WeakReference[TypefaceResource](res)
          oversize = res
        } else {
          primaryFaces.Add(key, res)
          faceOrder.Enqueue(key)
          faceCacheBytes += res.HeapByteSize
          while faceOrder.Count > 64 || faceCacheBytes > FaceCacheBudget {
            let oldKey = faceOrder.Dequeue()
            if !primaryFaces.Remove(oldKey, out var rm) { continue }
            faceCacheBytes -= rm.HeapByteSize
            liveFaces[oldKey] = WeakReference[TypefaceResource](rm)
            released ??= List[TypefaceResource]()
            released.Add(rm)
          }
        }
      }
      oversize?.Release()
      if let values = released { for v in values { v.Release() } }
      preloadFallbacks(families, weight, italic, sel.Family)
      return lease
    }

    private func preloadFallbacks(families string, weight int32, italic bool, primaryFamily string) {
      if families.IndexOf(',') < 0 { return }
      let primaryName = primaryFamily.Trim().ToLowerInvariant()
      lock primaryFacesLock {
        if pendingPreloads >= 64 { return }
        pendingPreloads++
        fallbackPreload = fallbackPreload.ContinueWith((_ Task) -> {
          try {
            for name in splitFamilies(families) {
              if name.Trim().ToLowerInvariant() != primaryName {
                using let _ = ResolveCachedPrimary(name, weight, italic)
              }
            }
          } finally { lock primaryFacesLock { pendingPreloads-- } }
        }, TaskScheduler.Default)
      }
    }

    internal func ResolveCachedPath(path string, faceIndex uint32, weight int32) TypefaceLease {
      let key = FaceKey("\0" + path + "#" + faceIndex.ToString(), weight, false, 0uL)
      lock (primaryFacesLock) { if let ex = tryLeaseLocked(key) { return ex } }
      let sel = FontSel(path, path, nil, faceIndex)
      var released List[TypefaceResource]?
      var oversize TypefaceResource?
      var lease TypefaceLease
      lock (primaryFacesLock) {
        if let ex = tryLeaseLocked(key) { return ex }
        for e in liveFaces {
          if !e.Value.TryGetTarget(out var r) || r.IsDisposed { liveFaces.Remove(e.Key) }
        }
        let res = createResource(sel, weight)
        lease = res.Lease()
        if res.HeapByteSize > FaceCacheBudget {
          liveFaces[key] = WeakReference[TypefaceResource](res)
          oversize = res
        } else {
          primaryFaces.Add(key, res)
          faceOrder.Enqueue(key)
          faceCacheBytes += res.HeapByteSize
          while faceOrder.Count > 64 || faceCacheBytes > FaceCacheBudget {
            let oldKey = faceOrder.Dequeue()
            if !primaryFaces.Remove(oldKey, out var rm) { continue }
            faceCacheBytes -= rm.HeapByteSize
            liveFaces[oldKey] = WeakReference[TypefaceResource](rm)
            released ??= List[TypefaceResource]()
            released.Add(rm)
          }
        }
      }
      oversize?.Release()
      if let values = released { for v in values { v.Release() } }
      return lease
    }

    internal func TrimCaches(clearFaces bool = false) {
      lock (runCacheLock) {
        runCacheMap.Clear()
        runCacheList.Clear()
        runCacheBytes = 0L
      }
      if !clearFaces { return }
      var released List[TypefaceResource]?
      lock (primaryFacesLock) {
        while faceOrder.Count > 0 {
          let oldKey = faceOrder.Dequeue()
          if !primaryFaces.Remove(oldKey, out var rm) { continue }
          faceCacheBytes -= rm.HeapByteSize
          liveFaces[oldKey] = WeakReference[TypefaceResource](rm)
          released ??= List[TypefaceResource]()
          released.Add(rm)
        }
        faceCacheBytes = 0L
      }
      if let values = released { for v in values { v.Release() } }
    }

    internal func ProfileResources(recorder FrameRecorder) {
      lock primaryFacesLock {
        for r in primaryFaces.Values { r.Profile(recorder) }
        for w in liveFaces.Values { if w.TryGetTarget(out var live) { live.Profile(recorder) } }
      }
    }
  }
}

internal sealed class BidiResolution {
  shared {
    internal let Ltr BidiResolution = BidiResolution(nil, false)
    internal let Rtl BidiResolution = BidiResolution(nil, true)
  }

  internal prop Info Unicode.Bidi.BidiInfo? { get; set; }
  internal prop RightToLeft bool { get; set; }

  internal init(info Unicode.Bidi.BidiInfo?, rightToLeft bool) {
    Info = info
    RightToLeft = rightToLeft
  }
}
