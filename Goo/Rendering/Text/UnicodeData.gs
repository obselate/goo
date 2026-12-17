package Goo

import System
import System.Collections.Generic
import System.IO
import System.Text

internal data struct UnicodeRangeBounds(Starts []int32, Ends []int32)

internal data struct TextSubRangeTable[T](Bounds UnicodeRangeBounds, Values []T) {
  internal func Lookup(value int32, fallback T) T {
    let i = UnicodeData.Find(Bounds, value)
    return i < 0 ? fallback : Values[i]
  }
}

internal class UnicodeData {
  shared {
    internal func Open(name string) BinaryReader {
      let s = typeof(UnicodeData).Assembly.GetManifestResourceStream("Goo.Text.Data." + name)
        ?? throw FileNotFoundException("Goo Unicode data is missing", name)
      return BinaryReader(s)
    }

    internal func Find(bounds UnicodeRangeBounds, value int32) int32 {
      var lo = 0
      var hi = bounds.Starts.Length - 1
      while lo <= hi {
        let m = lo + (hi - lo) / 2
        if value < bounds.Starts[m] { hi = m - 1 }
        else if value > bounds.Ends[m] { lo = m + 1 }
        else { return m }
      }
      return -1
    }

    internal func ReadTable[T](r BinaryReader, read Func[BinaryReader, T]) TextSubRangeTable[T] {
      let n = r.ReadInt32()
      let starts = [n]int32
      let ends = [n]int32
      let vals = [n]T
      for i in 0 ... n {
        starts[i] = r.ReadInt32()
        ends[i] = r.ReadInt32()
        vals[i] = read(r)
      }
      return TextSubRangeTable[T](UnicodeRangeBounds(starts, ends), vals)
    }

    internal func Load[T](name string, read Func[BinaryReader, T]) TextSubRangeTable[T] {
      using let r = Open(name)
      return ReadTable[T](r, read)
    }
  }
}

internal class UnicodeLineBreakData {
  shared {
    private let table TextSubRangeTable[TextSubLB] = UnicodeData.Load[TextSubLB](
      "UnicodeLineBreakData.bin", r -> TextSubLB(int32(r.ReadByte())))
    internal func Classify(value int32) TextSubLB -> table.Lookup(value, TextSubLB.XX)
  }
}

internal class UnicodeLineBreakContext {
  shared {
    internal const EastAsian uint8 = 1u
    internal const InitialQuote uint8 = 2u
    internal const FinalQuote uint8 = 4u
    internal const ExtendedPictographic uint8 = 8u
    internal const ExtendedPictographicUnassigned uint8 = 16u
    internal const CombiningMark uint8 = 32u

    private let table TextSubRangeTable[uint8] =
      UnicodeData.Load[uint8]("UnicodeLineBreakContext.bin", r -> r.ReadByte())
    internal func Classify(value int32) uint8 -> table.Lookup(value, uint8(0))
  }
}

internal enum TextSubGC {
  Other;
  CR;
  LF;
  Control;
  Extend;
  ZWJ;
  RegionalIndicator;
  Prepend;
  SpacingMark;
  L;
  V;
  T;
  LV;
  LVT;
}

internal enum TextSubInCB {
  None;
  Consonant;
  Extend;
  Linker;
}
internal data struct UnicodeGraphemeInfo(Class TextSubGC, InCB TextSubInCB, ExtendedPictographic bool)

internal class UnicodeGraphemeData {
  shared {
    private let table TextSubRangeTable[UnicodeGraphemeInfo] =
      UnicodeData.Load[UnicodeGraphemeInfo]("UnicodeGraphemeData.bin",
      r -> UnicodeGraphemeInfo(TextSubGC(int32(r.ReadByte())), TextSubInCB(int32(r.ReadByte())), r.ReadBoolean()))
    internal func Classify(value int32) UnicodeGraphemeInfo ->
      table.Lookup(value, UnicodeGraphemeInfo(TextSubGC.Other, TextSubInCB.None, false))
  }
}

internal class UnicodeScriptsData {
  shared {
    internal const CommonTag uint32 = 0x5A797979u
    internal const InheritedTag uint32 = 0x5A696E68u
    internal const UnknownTag uint32 = 0x5A7A7A7Au
    internal const LatinTag uint32 = 0x4C61746Eu

    private let table TextSubRangeTable[uint32] =
      UnicodeData.Load[uint32]("UnicodeScriptsData.bin", r -> r.ReadUInt32())
    internal func Classify(value int32) uint32 -> table.Lookup(value, UnknownTag)
  }
}

private data struct TextSubExtSpan(Offset int32, Count int32)
private data struct TextSubExtTable(Ranges TextSubRangeTable[TextSubExtSpan], Tags []uint32)

internal class UnicodeScriptExtensionsData {
  shared {
    private let table TextSubExtTable = load()
    internal func Contains(value int32, script uint32) bool -> hasTag(value, script, script)
    internal func AllowsAny(value int32) bool ->
      hasTag(value, UnicodeScriptsData.CommonTag, UnicodeScriptsData.InheritedTag)

    private func hasTag(value int32, a uint32, b uint32) bool {
      let i = UnicodeData.Find(table.Ranges.Bounds, value)
      if i < 0 {
        let s = UnicodeScriptsData.Classify(value)
        return s == a || s == b
      }
      let sp = table.Ranges.Values[i]
      for k in sp.Offset ... sp.Offset + sp.Count {
        if table.Tags[k] == a || table.Tags[k] == b { return true }
      }
      return false
    }

    private func load() TextSubExtTable {
      using let r = UnicodeData.Open("UnicodeScriptExtensionsData.bin")
      let tags = [r.ReadInt32()]uint32
      for i in 0 ... tags.Length { tags[i] = r.ReadUInt32() }
      return TextSubExtTable(UnicodeData.ReadTable[TextSubExtSpan](r,
        rd -> TextSubExtSpan(rd.ReadInt32(), rd.ReadInt32())), tags)
    }
  }
}

internal data struct UnicodeGraphemeScalar(Start int32, End int32, Class TextSubGC,
  InCB TextSubInCB, ExtendedPictographic bool)

internal class UnicodeGraphemes {
  shared {
    private func has(c TextSubGC, mask uint32) bool -> (mask & (1u << int32(c))) != 0u
    private func isCrLf2(t string, i int32) bool -> i > 0 && t[i] == '\n' && t[i - 1] == '\r'

    internal func Starts(text string) []int32 ->
      Starts(text, List[UnicodeGraphemeScalar](0), List[int32](text?.Length ?? 0)).ToArray()

    internal func Starts(text string, scalars List[UnicodeGraphemeScalar],
      starts List[int32]) List[int32] {
      ArgumentNullException.ThrowIfNull(text)
      scalars.Clear()
      starts.Clear()
      let len = text.Length
      if len == 0 { return starts }
      if starts.Capacity < len { starts.Capacity = len }
      if Ascii.IsValid(text.AsSpan()) {
        for i in 0 ... len { if !isCrLf2(text, i) { starts.Add(i) } }
        return starts
      }
      if scalars.Capacity < len { scalars.Capacity = len }
      var cur = 0
      while cur < len {
        let _ = Rune.DecodeFromUtf16(text.AsSpan(cur, len - cur), out var rune, out var cons)
        let info = UnicodeGraphemeData.Classify(rune.Value)
        scalars.Add(UnicodeGraphemeScalar(cur, cur + cons, info.Class, info.InCB, info.ExtendedPictographic))
        cur += cons
      }
      starts.Add(0)
      for i in 1 ... scalars.Count { if breakBetween(scalars, i) { starts.Add(scalars[i].Start) } }
      return starts
    }

    internal func Count(text string, scalars List[UnicodeGraphemeScalar], starts List[int32]) int32 {
      if text.Length == 0 { return 0 }
      if !Ascii.IsValid(text.AsSpan()) { return Starts(text, scalars, starts).Count }
      var n = text.Length
      for i in 1 ... text.Length { if isCrLf2(text, i) { n-- } }
      return n
    }

    internal func IsBoundary(text string, offset int32, scalars List[UnicodeGraphemeScalar],
      starts List[int32]) bool ->
      offset == 0 || offset == text.Length ? true
        : Ascii.IsValid(text.AsSpan()) ? !isCrLf2(text, offset)
        : Starts(text, scalars, starts).BinarySearch(offset) >= 0

    internal func Previous(text string, offset int32, scalars List[UnicodeGraphemeScalar],
      starts List[int32]) int32 {
      var prior = 0
      for v in Starts(text, scalars, starts) {
        if v >= offset { break }
        prior = v
      }
      return prior
    }

    internal func Next(text string, offset int32, scalars List[UnicodeGraphemeScalar],
      starts List[int32]) int32 {
      for v in Starts(text, scalars, starts) { if v > offset { return v } }
      return text.Length
    }

    private func breakBetween(s List[UnicodeGraphemeScalar], i int32) bool {
      let l = s[i - 1].Class
      let r = s[i].Class
      if l == TextSubGC.CR && r == TextSubGC.LF { return false }
      if has(l, 0x000Eu) || has(r, 0x000Eu) { return true }
      if (l == TextSubGC.L && has(r, 0x3600u)) || (has(l, 0x1400u) && has(r, 0x0C00u))
        || (has(l, 0x2800u) && r == TextSubGC.T) || has(r, 0x0130u) || l == TextSubGC.Prepend {
        return false
      }
      if s[i].InCB == TextSubInCB.Consonant {
        var c = i - 1
        var sawLinker = false
        while c >= 0 && (s[c].InCB == TextSubInCB.Extend || s[c].InCB == TextSubInCB.Linker) {
          if s[c].InCB == TextSubInCB.Linker { sawLinker = true }
          c--
        }
        if sawLinker && c >= 0 && s[c].InCB == TextSubInCB.Consonant { return false }
      }
      if s[i].ExtendedPictographic && l == TextSubGC.ZWJ {
        var c = i - 2
        while c >= 0 && s[c].Class == TextSubGC.Extend { c-- }
        if c >= 0 && s[c].ExtendedPictographic { return false }
      }
      if l == TextSubGC.RegionalIndicator && r == TextSubGC.RegionalIndicator {
        var c = i - 1
        while c >= 0 && s[c].Class == TextSubGC.RegionalIndicator { c-- }
        return (i - 1 - c) % 2 == 0
      }
      return true
    }
  }
}

internal data struct UnicodeScriptRun(Start int32, Length int32, Script uint32)
private data struct UnicodeScriptScalar(Start int32, Value int32, Script uint32)
private data struct UnicodeScriptCluster(Start int32, End int32, ScalarStart int32,
  ScalarEnd int32, Script uint32, PairValue int32)
private data struct UnicodeScriptPair(Index int32, Value int32)

internal sealed class UnicodeTextAnalysisScratchScope {
  internal let GraphemeScalars List[UnicodeGraphemeScalar] = List[UnicodeGraphemeScalar]()
  internal let GlyphStarts List[int32] = List[int32]()

  private func reset[T](list List[T], req int32) List[T] {
    list.Clear()
    if req > list.Capacity { list.Capacity = req }
    return list
  }

  internal func BeginGraphemeScalars(req int32) List[UnicodeGraphemeScalar] ->
    reset[UnicodeGraphemeScalar](GraphemeScalars, req)
  internal func BeginGlyphStarts(req int32) List[int32] -> reset[int32](GlyphStarts, req)

  internal func Clear() {
    GraphemeScalars.Clear()
    GlyphStarts.Clear()
  }
}

internal sealed class UnicodeTextAnalysisScratch {
  private let scopes []UnicodeTextAnalysisScratchScope? = [2]UnicodeTextAnalysisScratchScope?
  private var active int32
  internal var ScriptText string?
  internal var ScriptRuns List[UnicodeScriptRun]?

  internal func Rent(required int32) UnicodeTextAnalysisScratchScope {
    if required < 0 { throw ArgumentOutOfRangeException("required") }
    let idx = active
    active++
    if required > 4096 || idx >= 2 { return UnicodeTextAnalysisScratchScope() }
    scopes[idx] ??= UnicodeTextAnalysisScratchScope()
    return scopes[idx]!!
  }

  internal func Return(value UnicodeTextAnalysisScratchScope) {
    if active <= 0 { throw InvalidOperationException("Unicode text scratch is not active") }
    value.Clear()
    active--
  }
}

internal class UnicodeScripts {
  shared {
    private let singlePairs []int32 = []int32{0x28, 0x29, 0x5B, 0x5D, 0x7B, 0x7D, 0x169B, 0x169C,
      0x2045, 0x2046, 0x207D, 0x207E, 0x208D, 0x208E, 0x2308, 0x2309, 0x230A, 0x230B, 0x2329, 0x232A,
      0x27C5, 0x27C6, 0x298D, 0x2990, 0x298E, 0x298F, 0x29FC, 0x29FD, 0xFF08, 0xFF09, 0xFF3B, 0xFF3D,
      0xFF5B, 0xFF5D, 0xFF5F, 0xFF60, 0xFF62, 0xFF63}

    internal func Resolve(text string, scratch UnicodeTextAnalysisScratchScope) List[UnicodeScriptRun] {
      ArgumentNullException.ThrowIfNull(text)
      let len = text.Length
      if len == 0 { return List[UnicodeScriptRun]() }
      if Ascii.IsValid(text.AsSpan()) {
        var sc = UnicodeScriptsData.CommonTag
        for ch in text {
          if (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') {
            sc = UnicodeScriptsData.LatinTag
            break
          }
        }
        let runs = List[UnicodeScriptRun](1)
        runs.Add(UnicodeScriptRun(0, len, sc))
        return runs
      }
      let starts = UnicodeGraphemes.Starts(text, scratch.BeginGraphemeScalars(len),
        scratch.BeginGlyphStarts(len))
      let scalars = List[UnicodeScriptScalar](len)
      var cur = 0
      while cur < len {
        let _ = Rune.DecodeFromUtf16(text.AsSpan(cur, len - cur), out var rune, out var cons)
        scalars.Add(UnicodeScriptScalar(cur, rune.Value, UnicodeScriptsData.Classify(rune.Value)))
        cur += cons
      }
      let clusters = List[UnicodeScriptCluster](starts.Count)
      var si = 0
      for i in 0 ... starts.Count {
        let end = i + 1 < starts.Count ? starts[i + 1] : len
        let s0 = si
        var sc = 0u
        var inh = true
        var pv = -1
        while si < scalars.Count && scalars[si].Start < end {
          let s = scalars[si]
          if sc == 0u && !isImp(s.Script) { sc = s.Script }
          if s.Script == UnicodeScriptsData.CommonTag { inh = false }
          if pv < 0 && pairFor(s.Value) >= 0 { pv = s.Value }
          si++
        }
        clusters.Add(UnicodeScriptCluster(starts[i], end, s0, si,
          sc != 0u ? sc : inh ? UnicodeScriptsData.InheritedTag : UnicodeScriptsData.CommonTag, pv))
      }
      resolvePairs(clusters, scalars)
      let next = [clusters.Count]uint32
      var ns = 0u
      for k in 0 ... clusters.Count {
        let idx = clusters.Count - 1 - k
        next[idx] = ns
        if !isImp(clusters[idx].Script) { ns = clusters[idx].Script }
      }
      var prior = 0u
      for i in 0 ... clusters.Count {
        let c = clusters[i]
        if isImp(c.Script) {
          let sc = prior != 0u && canUse(c, scalars, prior) ? prior
            : next[i] != 0u && canUse(c, scalars, next[i]) ? next[i] : c.Script
          setScript(clusters, i, sc)
        }
        if !isImp(clusters[i].Script) { prior = clusters[i].Script }
      }
      let runs = List[UnicodeScriptRun]()
      for c in clusters {
        let last = runs.Count - 1
        if last >= 0 && runs[last].Script == c.Script && runs[last].Start + runs[last].Length == c.Start {
          runs[last] = UnicodeScriptRun(runs[last].Start, c.End - runs[last].Start, runs[last].Script)
        } else { runs.Add(UnicodeScriptRun(c.Start, c.End - c.Start, c.Script)) }
      }
      return runs
    }

    private func resolvePairs(clusters List[UnicodeScriptCluster], scalars List[UnicodeScriptScalar]) {
      let stack = List[UnicodeScriptPair]()
      for i in 0 ... clusters.Count {
        let v = clusters[i].PairValue
        if v < 0 { continue }
        let p = pairFor(v)
        if v == 0x298F || (v != 0x298E && p > v) {
          stack.Add(UnicodeScriptPair(i, v))
          continue
        }
        var m = stack.Count - 1
        while m >= 0 && pairFor(stack[m].Value) != v { m-- }
        if m < 0 { continue }
        let openIdx = stack[m].Index
        stack.RemoveRange(m, stack.Count - m)
        let os = clusters[openIdx].Script
        let cs = clusters[i].Script
        if !isImp(os) && !isImp(cs) { continue }
        var cand = !isImp(os) ? os : !isImp(cs) ? cs : 0u
        if cand == 0u {
          var j = openIdx - 1
          while j >= 0 && isImp(clusters[j].Script) { j-- }
          var r = i + 1
          while j < 0 && r < clusters.Count && isImp(clusters[r].Script) { r++ }
          cand = j >= 0 ? clusters[j].Script : r < clusters.Count ? clusters[r].Script : 0u
        }
        if cand == 0u || !canUse(clusters[openIdx], scalars, cand) || !canUse(clusters[i], scalars, cand) {
          continue
        }
        if isImp(os) { setScript(clusters, openIdx, cand) }
        if isImp(cs) { setScript(clusters, i, cand) }
      }
    }

    private func setScript(clusters List[UnicodeScriptCluster], i int32, sc uint32) {
      let v = clusters[i]
      clusters[i] = UnicodeScriptCluster(v.Start, v.End, v.ScalarStart, v.ScalarEnd, sc, v.PairValue)
    }

    private func canUse(c UnicodeScriptCluster, scalars List[UnicodeScriptScalar], sc uint32) bool {
      for i in c.ScalarStart ... c.ScalarEnd {
        let v = scalars[i].Value
        if !UnicodeScriptExtensionsData.AllowsAny(v) && !UnicodeScriptExtensionsData.Contains(v, sc) {
          return false
        }
      }
      return c.ScalarStart < c.ScalarEnd
    }

    private func isImp(s uint32) bool ->
      s == 0u || s == UnicodeScriptsData.CommonTag || s == UnicodeScriptsData.InheritedTag

    private func pairFor(v int32) int32 {
      if (v >= 0x0F3A && v <= 0x0F3D) || (v >= 0x2768 && v <= 0x2775) || (v >= 0x27E6 && v <= 0x27EF)
        || (v >= 0x29D8 && v <= 0x29DB) || (v >= 0x2E22 && v <= 0x2E29)
        || (v >= 0x3008 && v <= 0x3011) || (v >= 0x3014 && v <= 0x301B) { return v ^ 1 }
      if (v >= 0x2983 && v <= 0x298C) || (v >= 0x2991 && v <= 0x2998)
        || (v >= 0x2E55 && v <= 0x2E5C) || (v >= 0xFE59 && v <= 0xFE5E) {
        return (v & 1) != 0 ? v + 1 : v - 1
      }
      let i = Array.IndexOf(singlePairs, v)
      return i < 0 ? -1 : singlePairs[i ^ 1]
    }
  }
}
