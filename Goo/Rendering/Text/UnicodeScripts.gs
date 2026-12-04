package Goo

import System
import System.Collections.Generic
import System.Text

internal data struct UnicodeScriptRun(Start int32, Length int32, Script uint32) { }

private data struct UnicodeScriptScalar(Start int32, End int32, Value int32, Script uint32) { }

private data struct UnicodeScriptCluster(Start int32, End int32, ScalarStart int32,
  ScalarEnd int32, Script uint32, PairValue int32) { }

private data struct UnicodeScriptPair(Index int32, Value int32) { }

internal sealed class UnicodeTextAnalysisScratchScope {
  internal let GraphemeScalars List[UnicodeGraphemeScalar]
  internal let ScriptStarts List[int32]
  internal let FallbackStarts List[int32]
  internal let GlyphStarts List[int32]
  internal let ScriptScalars List[UnicodeScriptScalar]
  internal let ScriptClusters List[UnicodeScriptCluster]
  internal let ScriptNext List[uint32]
  internal let ScriptPairs List[UnicodeScriptPair]
  internal let ScriptRuns List[UnicodeScriptRun]
  internal let FallbackCandidates List[TypefaceLease]
  internal let VisualClusters List[TextVisualCluster]
  internal let LogicalClusters List[int32]

  internal init() {
    GraphemeScalars = List[UnicodeGraphemeScalar]()
    ScriptStarts = List[int32]()
    FallbackStarts = List[int32]()
    GlyphStarts = List[int32]()
    ScriptScalars = List[UnicodeScriptScalar]()
    ScriptClusters = List[UnicodeScriptCluster]()
    ScriptNext = List[uint32]()
    ScriptPairs = List[UnicodeScriptPair]()
    ScriptRuns = List[UnicodeScriptRun]()
    FallbackCandidates = List[TypefaceLease]()
    VisualClusters = List[TextVisualCluster]()
    LogicalClusters = List[int32]()
  }

  internal func BeginGraphemeScalars(required int32) List[UnicodeGraphemeScalar] -> begin(GraphemeScalars, required)

  internal func BeginScriptStarts(required int32) List[int32] -> begin(ScriptStarts, required)

  internal func BeginFallbackStarts(required int32) List[int32] -> begin(FallbackStarts, required)

  internal func BeginGlyphStarts(required int32) List[int32] -> begin(GlyphStarts, required)

  internal func BeginScriptScalars(required int32) List[UnicodeScriptScalar] -> begin(ScriptScalars, required)

  internal func BeginScriptClusters(required int32) List[UnicodeScriptCluster] -> begin(ScriptClusters, required)

  internal func BeginScriptNext(required int32) List[uint32] -> begin(ScriptNext, required)

  internal func BeginScriptPairs(required int32) List[UnicodeScriptPair] -> begin(ScriptPairs, required)

  internal func BeginScriptRuns(required int32) List[UnicodeScriptRun] -> begin(ScriptRuns, required)

  internal func BeginVisualClusters(required int32) List[TextVisualCluster] -> begin(VisualClusters, required)

  internal func BeginLogicalClusters(required int32) List[int32] -> begin(LogicalClusters, required)

  internal func BeginFallbackCandidates() List[TypefaceLease] {
    FallbackCandidates.Clear()
    return FallbackCandidates
  }

  internal func Clear() {
    GraphemeScalars.Clear()
    ScriptStarts.Clear()
    FallbackStarts.Clear()
    GlyphStarts.Clear()
    ScriptScalars.Clear()
    ScriptClusters.Clear()
    ScriptNext.Clear()
    ScriptPairs.Clear()
    ScriptRuns.Clear()
    FallbackCandidates.Clear()
    VisualClusters.Clear()
    LogicalClusters.Clear()
  }

  private func begin[T](values List[T], required int32) List[T] {
    values.Clear()
    if required > values.Capacity {
      values.Capacity = required
    }
    return values
  }
}

internal sealed class UnicodeTextAnalysisScratch {
  private const RetainedCapacity int32 = 4096
  private const RetainedScopeCount int32 = 2
  private let scopes []UnicodeTextAnalysisScratchScope?
  private var active int32

  internal init() {
    scopes = [RetainedScopeCount]UnicodeTextAnalysisScratchScope?
  }

  internal func Rent(required int32) UnicodeTextAnalysisScratchScope {
    if required < 0 { throw ArgumentOutOfRangeException("required") }
    let index = active
    active = active + 1
    if required <= RetainedCapacity && index < RetainedScopeCount {
      var value = scopes[index]
      if value == nil {
        value = UnicodeTextAnalysisScratchScope()
        scopes[index] = value
      }
      return value
    }
    return UnicodeTextAnalysisScratchScope()
  }

  internal func Return(value UnicodeTextAnalysisScratchScope) {
    if active <= 0 { throw InvalidOperationException("Unicode text scratch is not active") }
    value.Clear()
    active = active - 1
  }
}

internal class UnicodeScripts {
  shared {
    internal func Resolve(text string, scratch UnicodeTextAnalysisScratchScope)
    List[UnicodeScriptRun]{
      if text == nil { throw ArgumentNullException("text") }
      if text.Length == 0 { return scratch.BeginScriptRuns(0) }
      if Ascii.IsValid(text.AsSpan()) {
        var script = UnicodeScriptsData.CommonTag
        for character in text {
          if character >= 'A' && character <= 'Z' || character >= 'a' && character <= 'z' {
            script = UnicodeScriptsData.LatinTag
            break
          }
        }
        let runs = scratch.BeginScriptRuns(1)
        runs.Add(UnicodeScriptRun(0, text.Length, script))
        return runs
      }
      let runs = scratch.BeginScriptRuns(text.Length)
      let graphemeScalars = scratch.BeginGraphemeScalars(text.Length)
      let starts = scratch.BeginScriptStarts(text.Length)
      UnicodeGraphemes.Starts(text, graphemeScalars, starts)
      let scalars = scratch.BeginScriptScalars(text.Length)
      DecodeScalars(text, scalars)
      let clusters = scratch.BeginScriptClusters(starts.Count)
      BuildClusters(text.Length, starts, scalars, clusters)
      let pairs = scratch.BeginScriptPairs(clusters.Count)
      ResolvePairedPunctuation(clusters, scalars, pairs)
      let next = scratch.BeginScriptNext(clusters.Count)
      ResolveContext(clusters, scalars, next)
      return BuildRuns(clusters, runs)
    }

    private func DecodeScalars(text string, scalars List[UnicodeScriptScalar]) {
      var cursor int32 = 0
      while cursor < text.Length {
        let _ = Rune.DecodeFromUtf16(text.AsSpan(cursor, text.Length - cursor), out var rune,
          out var consumed)
        scalars.Add(UnicodeScriptScalar(cursor, cursor + consumed, rune.Value,
          UnicodeScriptsData.Classify(rune.Value)))
        cursor = cursor + consumed
      }
    }

    private func BuildClusters(textLength int32, starts List[int32],
      scalars List[UnicodeScriptScalar], clusters List[UnicodeScriptCluster]) {
        var scalarIndex int32 = 0
        var clusterIndex int32 = 0
        while clusterIndex < starts.Count {
          let start = starts[clusterIndex]
          let end = if clusterIndex + 1 < starts.Count { starts[clusterIndex + 1] }
          else { textLength }
          let scalarStart = scalarIndex
          var script uint32 = 0u
          var inheritedOnly bool = true
          var pairValue int32 = -1
          while scalarIndex < scalars.Count && scalars[scalarIndex].Start < end {
            let scalar = scalars[scalarIndex]
            if script == 0u && !IsImplicit(scalar.Script) { script = scalar.Script }
            if scalar.Script == UnicodeScriptsData.CommonTag { inheritedOnly = false }
            if pairValue < 0 && PairFor(scalar.Value) >= 0 { pairValue = scalar.Value }
            scalarIndex++
          }
          if script == 0u {
            script = if inheritedOnly { UnicodeScriptsData.InheritedTag }
            else { UnicodeScriptsData.CommonTag }
          }
          clusters.Add(UnicodeScriptCluster(start, end, scalarStart, scalarIndex, script, pairValue))
          clusterIndex++
        }
      }

    private func ResolvePairedPunctuation(clusters List[UnicodeScriptCluster],
      scalars List[UnicodeScriptScalar], stack List[UnicodeScriptPair]) {
        var index int32 = 0
        while index < clusters.Count {
          let value = clusters[index].PairValue
          if value >= 0 {
            let partner = PairFor(value)
            if partner >= 0 {
              if IsOpeningPair(value, partner) {
                stack.Add(UnicodeScriptPair(index, value))
              } else {
                var matched int32 = -1
                var cursor = stack.Count - 1
                while cursor >= 0 {
                  if PairFor(stack[cursor].Value) == value {
                    matched = cursor
                    break
                  }
                  cursor--
                }
                if matched >= 0 {
                  let opening = stack[matched].Index
                  ResolvePair(clusters, scalars, opening, index)
                  while stack.Count > matched { stack.RemoveAt(stack.Count - 1) }
                }
              }
            }
          }
          index++
        }
      }

    private func ResolvePair(clusters List[UnicodeScriptCluster],
      scalars List[UnicodeScriptScalar], opening int32, closing int32) {
        let openingScript = clusters[opening].Script
        let closingScript = clusters[closing].Script
        if !IsImplicit(openingScript) && !IsImplicit(closingScript) {
          return
        }
        let candidate = if !IsImplicit(openingScript) { openingScript }
        else if !IsImplicit(closingScript) { closingScript }
        else { FindOuterScript(clusters, opening, closing) }
        if candidate == 0u { return }
        if !CanUseCluster(clusters[opening], scalars, candidate)
          || !CanUseCluster(clusters[closing], scalars, candidate) { return }
        if IsImplicit(openingScript) {
          let value = clusters[opening]
          clusters[opening] = UnicodeScriptCluster(value.Start, value.End, value.ScalarStart,
            value.ScalarEnd, candidate, value.PairValue)
        }
        if IsImplicit(closingScript) {
          let value = clusters[closing]
          clusters[closing] = UnicodeScriptCluster(value.Start, value.End, value.ScalarStart,
            value.ScalarEnd, candidate, value.PairValue)
        }
      }

    private func FindOuterScript(clusters List[UnicodeScriptCluster], opening int32,
      closing int32) uint32{
        var index = opening - 1
        while index >= 0 {
          let script = clusters[index].Script
          if !IsImplicit(script) { return script }
          index--
        }
        index = closing + 1
        while index < clusters.Count {
          let script = clusters[index].Script
          if !IsImplicit(script) { return script }
          index++
        }
        return 0u
      }

    private func ResolveContext(clusters List[UnicodeScriptCluster],
      scalars List[UnicodeScriptScalar], next List[uint32]) {
        var fill int32 = 0
        while fill < clusters.Count {
          next.Add(0u)
          fill++
        }
        var nextScript uint32 = 0u
        var index = clusters.Count - 1
        while index >= 0 {
          next[index] = nextScript
          let script = clusters[index].Script
          if !IsImplicit(script) { nextScript = script }
          index--
        }

        var priorScript uint32 = 0u
        index = 0
        while index < clusters.Count {
          let cluster = clusters[index]
          if IsImplicit(cluster.Script) {
            var resolved uint32 = 0u
            if priorScript != 0u && CanUseCluster(cluster, scalars, priorScript) {
              resolved = priorScript
            } else if next[index] != 0u && CanUseCluster(cluster, scalars, next[index]) {
              resolved = next[index]
            }
            if resolved == 0u {
              resolved = if cluster.Script == UnicodeScriptsData.InheritedTag {
                UnicodeScriptsData.InheritedTag
              } else {
                UnicodeScriptsData.CommonTag
              }
            }
            clusters[index] = UnicodeScriptCluster(cluster.Start, cluster.End,
              cluster.ScalarStart, cluster.ScalarEnd, resolved, cluster.PairValue)
          }
          let resolvedScript = clusters[index].Script
          if !IsImplicit(resolvedScript) { priorScript = resolvedScript }
          index++
        }
      }

    private func CanUseCluster(cluster UnicodeScriptCluster,
      scalars List[UnicodeScriptScalar], script uint32) bool{
        var found = false
        var scalarIndex = cluster.ScalarStart
        while scalarIndex < cluster.ScalarEnd {
          let scalar = scalars[scalarIndex]
          found = true
          if !UnicodeScriptExtensionsData.AllowsAny(scalar.Value)
            && !UnicodeScriptExtensionsData.Contains(scalar.Value, script) {
              return false
            }
          scalarIndex++
        }
        return found
      }

    private func BuildRuns(clusters List[UnicodeScriptCluster],
      runs List[UnicodeScriptRun]) List[UnicodeScriptRun]{
        if clusters.Count == 0 { return runs }
        var start = clusters[0].Start
        var end = clusters[0].End
        var script = clusters[0].Script
        var index int32 = 1
        while index < clusters.Count {
          let cluster = clusters[index]
          if cluster.Script == script && cluster.Start == end {
            end = cluster.End
          } else {
            runs.Add(UnicodeScriptRun(start, end - start, script))
            start = cluster.Start
            end = cluster.End
            script = cluster.Script
          }
          index++
        }
        runs.Add(UnicodeScriptRun(start, end - start, script))
        return runs
      }

    private func IsImplicit(script uint32) bool -> script == 0u || script == UnicodeScriptsData.CommonTag
      || script == UnicodeScriptsData.InheritedTag

    private func IsOpeningPair(value int32, partner int32) bool ->
      value == 0x298F || (value != 0x298E && partner > value)

    private func PairFor(value int32) int32 {
      if (value >= 0x0F3A && value <= 0x0F3D) || (value >= 0x2768 && value <= 0x2775)
        || (value >= 0x27E6 && value <= 0x27EF) || (value >= 0x29D8 && value <= 0x29DB)
        || (value >= 0x2E22 && value <= 0x2E29) || (value >= 0x3008 && value <= 0x3011)
        || (value >= 0x3014 && value <= 0x301B) {
        return value ^ 1
      }
      if (value >= 0x2983 && value <= 0x298C) || (value >= 0x2991 && value <= 0x2998)
        || (value >= 0x2E55 && value <= 0x2E5C) || (value >= 0xFE59 && value <= 0xFE5E) {
        return (value & 1) != 0 ? value + 1 : value - 1
      }
      return switch value {
        case 0x28: 0x29
        case 0x29: 0x28
        case 0x5B: 0x5D
        case 0x5D: 0x5B
        case 0x7B: 0x7D
        case 0x7D: 0x7B
        case 0x169B: 0x169C
        case 0x169C: 0x169B
        case 0x2045: 0x2046
        case 0x2046: 0x2045
        case 0x207D: 0x207E
        case 0x207E: 0x207D
        case 0x208D: 0x208E
        case 0x208E: 0x208D
        case 0x2308: 0x2309
        case 0x2309: 0x2308
        case 0x230A: 0x230B
        case 0x230B: 0x230A
        case 0x2329: 0x232A
        case 0x232A: 0x2329
        case 0x27C5: 0x27C6
        case 0x27C6: 0x27C5
        case 0x298D: 0x2990
        case 0x298E: 0x298F
        case 0x298F: 0x298E
        case 0x2990: 0x298D
        case 0x29FC: 0x29FD
        case 0x29FD: 0x29FC
        case 0xFF08: 0xFF09
        case 0xFF09: 0xFF08
        case 0xFF3B: 0xFF3D
        case 0xFF3D: 0xFF3B
        case 0xFF5B: 0xFF5D
        case 0xFF5D: 0xFF5B
        case 0xFF5F: 0xFF60
        case 0xFF60: 0xFF5F
        case 0xFF62: 0xFF63
        case 0xFF63: 0xFF62
        case _: -1
      }
    }
  }
}
