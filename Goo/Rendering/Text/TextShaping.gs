package Goo

import System
import System.Collections.Concurrent
import System.Collections.Generic
import System.Diagnostics
import System.Text
import System.Threading
import System.Threading.Tasks

private data struct TextFontSelection(Family string, Path string?, Registration FontRegistration?) { }

private data struct TextProviderShapeResult(Workspace VulkanTextShapingWorkspace, Count int32) { }

private data struct TextPrimaryFaceKey(Families string, Weight int32, Italic bool, RegistryGeneration uint64) { }

private data struct FallbackGlyphCacheKey(
    Families string,
    Weight int32,
    Italic bool,
    Generation uint64,
    Script uint32,
    Codepoint uint32
) { }

internal data struct TextCacheStats(Bytes int64, Entries int32, Hits int64, Misses int64, Evictions int64) { }

private struct RunShapeCacheKey : IEquatable[RunShapeCacheKey] {
    internal var FaceId uint64
    internal var Direction uint32
    internal var Script uint32
    internal var Language string
    internal var Text string
    internal var Offset int32
    internal var Length int32

    func Equals(other RunShapeCacheKey) bool ->
    FaceId == other.FaceId && Direction == other.Direction && Script == other.Script
    && String.Equals(Language, other.Language, StringComparison.Ordinal)
    && MemoryExtensions.Equals(
        Text.AsSpan(Offset, Length),
        other.Text.AsSpan(other.Offset, other.Length),
        StringComparison.Ordinal
    )

    override func Equals(value object?) bool -> switch value {
        case other is RunShapeCacheKey: Equals(other)
        case _: false
    }

    override func GetHashCode() int32 {
        let hash = HashCode()
        hash.Add(FaceId)
        hash.Add(Direction)
        hash.Add(Script)
        hash.Add(Language, StringComparer.Ordinal)
        hash.Add(String.GetHashCode(Text.AsSpan(Offset, Length), StringComparison.Ordinal))
        return hash.ToHashCode()
    }
}

internal data struct CachedShapedRun(Glyphs[]VulkanTextGlyph, ByteSize int64) { }

private sealed class RunShapeCacheNode {
    internal var Key RunShapeCacheKey
    internal var Entry CachedShapedRun
    internal var Prev RunShapeCacheNode?
    internal var Next RunShapeCacheNode?
}

internal struct TextShapeContext {
    internal var Paragraph string
    internal var LineStart int32
    internal var Families string
    internal var Weight int32
    internal var Italic bool
    internal var RegistryGeneration uint64
    internal var Size float32
    internal var LetterSpacing float32
    internal var Language string
    internal var Primary TypefaceLease
    internal var FallbackCandidates List[TypefaceLease]
    internal var Scratch UnicodeTextAnalysisScratchScope
    internal var ScriptRuns List[UnicodeScriptRun]
    internal var LineRuns List[ShapedRun]?
    internal var ParagraphRuns List[ParagraphShapedRun]?
    internal var BoundaryFlags[]?uint8
    internal var Clusters[]?ParagraphCluster
    internal var Cursor float32
    internal var Extra float32
    internal var Ascent float32
    internal var Descent float32
    internal var HasCluster bool
}

internal partial class TextShaping {
    shared {
        internal const DirectionAuto int32 = 0
        internal const DirectionLtr int32 = 1
        internal const DirectionRtl int32 = 2
        internal const HbDirectionLtr uint32 = 4u
        internal const HbDirectionRtl uint32 = 5u
        internal const HbGlyphUnsafeToBreak uint32 = 1u
        internal const HbFixedScale float32 = 65536.0F
        private const BidiFirstRtlChar char = '\u0590'
        private const BidiFirstRtlCodepoint int32 = 0x0590
        private const NormalFontWeight int32 = 400

        private let PrimaryFaces Dictionary[TextPrimaryFaceKey, TypefaceResource] =
        Dictionary[TextPrimaryFaceKey, TypefaceResource]()
        private let LivePrimaryFaces Dictionary[TextPrimaryFaceKey, WeakReference[TypefaceResource]] =
        Dictionary[TextPrimaryFaceKey, WeakReference[TypefaceResource]]()
        private let PrimaryFaceOrder Queue[TextPrimaryFaceKey] = Queue[TextPrimaryFaceKey]()
        private let FamilySplitCache Dictionary[string, []string] =
        Dictionary[string, []string](StringComparer.Ordinal)
        private let PrimaryFacesLock object = Object()
        private var primaryFaceCacheBytes int64
        private var fallbackPreload Task = Task.CompletedTask
        private var pendingFallbackPreloads int32
        private const PrimaryFaceCacheCapacity int32 = 64
        private const MaxFallbackCandidates int32 = 32
        private const MaxFamilySplitCacheEntries int32 = 512
        private const PrimaryFaceCacheByteBudget int64 = 50331648L
        private const ShapingWorkspaceRetainedCapacity int32 = 4096
        private const InitialWorkspaceCapacity int32 = 256

        private const MaxRunShapeCacheBytes int64 = 6L * 1024L * 1024L
        private const RunShapeCacheMaxChars int32 = 512
        private const CachedRunBaseBytes int64 = 96L
        private const CachedGlyphStrideBytes int64 = 28L
        private let runCacheLock object = Object()
        private let runCacheMap Dictionary[RunShapeCacheKey, RunShapeCacheNode] =
        Dictionary[RunShapeCacheKey, RunShapeCacheNode]()
        private var runCacheHead RunShapeCacheNode?
        private var runCacheTail RunShapeCacheNode?
        private var runCacheBytes int64
        private var runCacheHits int64
        private var runCacheMisses int64
        private var runCacheEvictions int64

        private const MaxFallbackCacheEntries int32 = 16384
        private let fallbackGlyphCache ConcurrentDictionary[FallbackGlyphCacheKey, int32] =
        ConcurrentDictionary[FallbackGlyphCacheKey, int32]()
        private let fallbackCacheEvictLock object = Object()

        @ThreadStatic
        private var shapingWorkspace VulkanTextShapingWorkspace?
        @ThreadStatic
        private var textAnalysisScratch UnicodeTextAnalysisScratch?
        @ThreadStatic
        private var scriptText string?
        @ThreadStatic
        private var scriptRuns List[UnicodeScriptRun]?

        internal func RunShapeCacheStats() TextCacheStats {
            lock (runCacheLock) {
                return TextCacheStats(runCacheBytes, runCacheMap.Count, runCacheHits, runCacheMisses, runCacheEvictions)
            }
        }

        internal func Metrics(families string, size float32, weight int32, italic bool) TextFontMetrics {
            using let lease = ResolveCachedPrimary(families, weight, italic)
            return MetricsFor(lease.Provider.Metrics, size)
        }

        internal func MeasureLineUncached(
            paragraph string,
            start int32,
            length int32,
            families string,
            size float32,
            weight int32,
            italic bool,
            letterSpacing float32,
            direction int32,
            language string = "",
            resolution BidiResolution? = nil
        ) float32 {
            validateRange(paragraph, start, length, direction)
            ShapeUncached(
                paragraph,
                start,
                length,
                families,
                size,
                weight,
                italic,
                letterSpacing,
                direction,
                resolution,
                language,
                out var width,
                true
            )
            return width
        }

        internal func Ellipsize(
            text string,
            families string,
            size float32,
            weight int32,
            italic bool,
            letterSpacing float32,
            direction int32,
            maxWidth float32,
            out widthLimit float32,
            language string = "",
            shaped ShapedText? = nil
        ) string {
            widthLimit = maxWidth
            let ellipsis = "\u2026"
            let baseDirection = BaseDirection(text, direction)
            let elements = UnicodeGraphemes.Starts(text)
            if elements.Length == 0 {
                return ellipsis
            }
            let ellipsisWidth = MeasureUncached(
                ellipsis,
                families,
                size,
                weight,
                italic,
                letterSpacing,
                baseDirection,
                language
            )
            if ellipsisWidth > maxWidth {
                return ellipsis
            }
            if let shaped = shaped {
                if !shaped.HasRightToLeftRun && shaped.Runs.Count == 1 && letterSpacing >= 0.0F {
                    let run = shaped.Runs[0]
                    var cluster int32 = 0
                    for glyph in 0 ... run.Glyphs.Length {
                        if run.Points[glyph].X <= maxWidth - ellipsisWidth {
                            cluster = int32(run.Clusters[glyph])
                        }
                    }
                    var predicted int32 = 0
                    while predicted + 1 < elements.Length && elements[predicted + 1] <= cluster {
                        predicted++
                    }
                    let candidate = text.Substring(0, elements[predicted]) + ellipsis
                    let candidateWidth = MeasureUncached(
                        candidate,
                        families,
                        size,
                        weight,
                        italic,
                        letterSpacing,
                        baseDirection,
                        language
                    )
                    let fits = candidateWidth <= maxWidth
                    let adjacent = fits ? predicted + 1 : predicted - 1
                    if adjacent >= 0 && adjacent <= elements.Length {
                        let end = adjacent < elements.Length ? elements[adjacent] : text.Length
                        let neighbor = text.Substring(0, end) + ellipsis
                        let neighborWidth = MeasureUncached(
                            neighbor,
                            families,
                            size,
                            weight,
                            italic,
                            letterSpacing,
                            baseDirection,
                            language
                        )
                        if fits != (neighborWidth <= maxWidth) {
                            widthLimit = fits ? neighborWidth : candidateWidth
                            return fits ? candidate : neighbor
                        }
                    }
                }
            }
            var low int32 = 0
            var high = elements.Length
            while low < high {
                let middle = low + (high - low + 1) / 2
                let end = middle < elements.Length ? elements[middle] : text.Length
                if MeasureUncached(
                    text.Substring(0, end) + ellipsis,
                    families,
                    size,
                    weight,
                    italic,
                    letterSpacing,
                    baseDirection,
                    language
                ) <= maxWidth {
                    low = middle
                } else {
                    high = middle - 1
                }
            }
            return text.Substring(0, low < elements.Length ? elements[low] : text.Length) + ellipsis
        }

        internal func Shape(
            text string,
            families string,
            size float32,
            weight int32,
            italic bool,
            letterSpacing float32,
            direction int32,
            language string = ""
        ) ShapedText ->
        ShapeLine(text, 0, text.Length, families, size, weight, italic, letterSpacing, direction, nil, language)

        internal func ShapeLine(
            paragraph string,
            start int32,
            length int32,
            families string,
            size float32,
            weight int32,
            italic bool,
            letterSpacing float32,
            direction int32,
            resolution BidiResolution? = nil,
            language string = ""
        ) ShapedText {
            validateRange(paragraph, start, length, direction)
            guard let shaped = ShapeUncached(
                paragraph,
                start,
                length,
                families,
                size,
                weight,
                italic,
                letterSpacing,
                direction,
                resolution,
                language,
                out _
            ) else {
                throw InvalidOperationException("Text shaping produced no runs")
            }
            return shaped
        }

        internal func ResolveParagraph(text string, direction int32) BidiResolution ->
        ResolveBidi(text, direction)

        internal func BaseDirection(text string, direction int32) int32 {
            if direction == DirectionLtr || direction == DirectionRtl {
                return direction
            }
            return if ResolveBidi(text, direction).RightToLeft {
                DirectionRtl
            } else {
                DirectionLtr
            }
        }

        private func MeasureUncached(
            text string,
            families string,
            size float32,
            weight int32,
            italic bool,
            letterSpacing float32,
            direction int32,
            language string
        ) float32 ->
        MeasureLineUncached(text, 0, text.Length, families, size, weight, italic, letterSpacing, direction, language)

        private func ShapeUncached(
            paragraph string,
            lineStart int32,
            lineLength int32,
            families string,
            size float32,
            weight int32,
            italic bool,
            letterSpacing float32,
            direction int32,
            paragraphResolution BidiResolution?,
            language string,
            out width float32,
            measureOnly bool = false
        ) ShapedText? {
            width = 0.0F
            let text = measureOnly ? "" : paragraph.Substring(lineStart, lineLength)
            let registryGeneration = FontRegistry.Generation
            let primary = ResolveCachedPrimary(families, weight, italic, registryGeneration)
            let metrics = MetricsFor(primary.Provider.Metrics, size)
            let scratchOwner = AnalysisScratch()
            let scratch = scratchOwner.Rent(lineLength)
            let runs List[ShapedRun]? = measureOnly ? nil : List[ShapedRun]()
            let fallbackCandidates = scratch.BeginFallbackCandidates()
            var rightToLeft = direction == DirectionRtl
            try {
                if lineLength == 0 {
                    return if let runs = runs {
                        ShapedText(text, runs, width, metrics.Ascent, metrics.Descent, rightToLeft)
                    } else {
                        nil
                    }
                }
                let scriptRuns = ScriptRunsFor(paragraph, scratchOwner)
                var ctx = TextShapeContext{
                    Paragraph: paragraph,
                    LineStart: lineStart,
                    Families: families,
                    Weight: weight,
                    Italic: italic,
                    RegistryGeneration: registryGeneration,
                    Size: size,
                    LetterSpacing: letterSpacing,
                    Language: language,
                    Primary: primary,
                    FallbackCandidates: fallbackCandidates,
                    Scratch: scratch,
                    ScriptRuns: scriptRuns,
                    LineRuns: runs,
                    Ascent: metrics.Ascent,
                    Descent: metrics.Descent,
                }
                ShapeRange(ref ctx, lineStart, lineLength, direction, paragraphResolution, out rightToLeft, out _)
                width = ctx.Cursor + ctx.Extra
                return if let runs = runs {
                    ShapedText(text, runs, width, ctx.Ascent, ctx.Descent, rightToLeft)
                } else {
                    nil
                }
            } catch (error Exception) {
                if let runs = runs {
                    for run in runs {
                        run.Dispose()
                    }
                }
                rethrow
            } finally {
                for candidate in fallbackCandidates {
                    candidate.Dispose()
                }
                fallbackCandidates.Clear()
                primary.Dispose()
                scratchOwner.Return(scratch)
            }
        }

        internal func ShapeRange(
            ref ctx TextShapeContext,
            rangeStart int32,
            rangeLength int32,
            direction int32,
            paragraphResolution BidiResolution?,
            out rightToLeft bool,
            out hasBidiInfo bool
        ) {
            let resolution = paragraphResolution ?? ResolveBidi(ctx.Paragraph, direction)
            if resolution.Info == nil {
                rightToLeft = direction == DirectionRtl
                hasBidiInfo = false
                shapeDirectionalRange(ref ctx, rangeStart, rangeLength, rightToLeft)
                return
            }
            hasBidiInfo = true
            guard let info = resolution.Info else {
                throw InvalidOperationException("Bidi resolution has no paragraph information")
            }
            let rangeEnd = rangeStart + rangeLength
            var paragraphInfo Unicode.Bidi.ParagraphInfo
            var foundParagraph = false
            for candidate in info.Paragraphs {
                if rangeStart >= candidate.Range.Start && rangeEnd <= candidate.Range.End {
                    paragraphInfo = candidate
                    foundParagraph = true
                    break
                }
            }
            if !foundParagraph {
                throw ArgumentOutOfRangeException("length")
            }
            rightToLeft = paragraphInfo.Level.IsRtl()
            let visual = info.VisualRuns(paragraphInfo, Unicode.Bidi.TextRange(rangeStart, rangeEnd))
            for visualRun in visual.Item2 {
                let rtl = info.Levels[visualRun.Start].IsRtl()
                shapeDirectionalRange(ref ctx, visualRun.Start, visualRun.Length, rtl)
            }
        }

        private func shapeDirectionalRange(ref ctx TextShapeContext, rangeStart int32, rangeLength int32, rtl bool) {
            let rangeEnd = rangeStart + rangeLength
            let scriptRuns = ctx.ScriptRuns
            let first = firstScriptRun(scriptRuns, rangeStart)
            var last = first
            while last < scriptRuns.Count && scriptRuns[last].Start < rangeEnd {
                last++
            }
            let step = rtl ? -1 : 1
            var scriptIndex = rtl ? last - 1 : first
            while rtl ? scriptIndex >= first : scriptIndex < last {
                let scriptRun = scriptRuns[scriptIndex]
                let scriptEnd = scriptRun.Start + scriptRun.Length
                let start = scriptRun.Start < rangeStart ? rangeStart : scriptRun.Start
                let end = scriptEnd > rangeEnd ? rangeEnd : scriptEnd
                if end > start {
                    shapeScriptRange(ref ctx, start, end - start, rtl, scriptRun.Script)
                }
                scriptIndex = scriptIndex + step
            }
        }

        private func shapeScriptRange(
            ref ctx TextShapeContext,
            textStart int32,
            textLength int32,
            rtl bool,
            script uint32
        ) {
            let direction = rtl ? HbDirectionRtl : HbDirectionLtr
            if let cached = TryShapeWithCache(
                ctx.Paragraph,
                textStart,
                textLength,
                ctx.Primary,
                direction,
                script,
                ctx.Language
            ) {
                if !HasMissingGlyphs(cached.Glyphs, cached.Glyphs.Length) {
                    emitLeaf(
                        ref ctx,
                        textStart,
                        textLength,
                        rtl,
                        script,
                        ctx.Primary,
                        cached.Glyphs,
                        cached.Glyphs.Length
                    )
                    return
                }
                handleMissingFallback(
                    ref ctx,
                    textStart,
                    textLength,
                    rtl,
                    direction,
                    script,
                    cached.Glyphs,
                    cached.Glyphs.Length
                )
                return
            }
            let shaped = ShapeProviderSlice(
                ctx.Paragraph,
                textStart,
                textLength,
                ctx.Primary.Provider,
                direction,
                script,
                ctx.Language
            )
            let count = shaped.Count
            let buffer = shaped.Workspace.GlyphBuffer
            if !HasMissingGlyphs(buffer, count) {
                emitLeaf(ref ctx, textStart, textLength, rtl, script, ctx.Primary, buffer, count)
                return
            }
            let copy = [count]VulkanTextGlyph
            if count != 0 {
                Array.Copy(buffer, copy, count)
            }
            handleMissingFallback(ref ctx, textStart, textLength, rtl, direction, script, copy, count)
        }

        private func handleMissingFallback(
            ref ctx TextShapeContext,
            textStart int32,
            textLength int32,
            rtl bool,
            direction uint32,
            script uint32,
            primaryGlyphs[]VulkanTextGlyph,
            count int32
        ) {
            if ctx.FallbackCandidates.Count == 0 {
                for candidate in ResolveFallbackCandidates(ctx.Families, ctx.Weight, ctx.Italic, ctx.Primary) {
                    ctx.FallbackCandidates.Add(candidate)
                }
            }
            let boundaries = selectFallbackCandidates(
                ref ctx,
                textStart,
                textLength,
                direction,
                script,
                primaryGlyphs,
                count,
                out var selected
            )
            let n = boundaries.Count
            var idx = rtl ? n : 0
            while rtl ? idx > 0 : idx < n {
                var startIndex int32
                var endIndex int32
                if rtl {
                    let selection = selected[idx - 1]
                    startIndex = idx - 1
                    while startIndex > 0 && selected[startIndex - 1] == selection {
                        startIndex--
                    }
                    endIndex = idx
                    idx = startIndex
                } else {
                    let selection = selected[idx]
                    startIndex = idx
                    endIndex = idx + 1
                    while endIndex < n && selected[endIndex] == selection {
                        endIndex++
                    }
                    idx = endIndex
                }
                let groupStart = boundaries[startIndex]
                let groupEnd = endIndex < n ? boundaries[endIndex] : textLength
                let absStart = textStart + groupStart
                let len = groupEnd - groupStart
                let selectedLease = ctx.FallbackCandidates[selected[startIndex]]
                if let cached = TryShapeWithCache(
                    ctx.Paragraph,
                    absStart,
                    len,
                    selectedLease,
                    direction,
                    script,
                    ctx.Language
                ) {
                    emitLeaf(ref ctx, absStart, len, rtl, script, selectedLease, cached.Glyphs, cached.Glyphs.Length)
                } else {
                    let shaped = ShapeProviderSlice(
                        ctx.Paragraph,
                        absStart,
                        len,
                        selectedLease.Provider,
                        direction,
                        script,
                        ctx.Language
                    )
                    emitLeaf(
                        ref ctx,
                        absStart,
                        len,
                        rtl,
                        script,
                        selectedLease,
                        shaped.Workspace.GlyphBuffer,
                        shaped.Count
                    )
                }
            }
        }

        private func emitLeaf(
            ref ctx TextShapeContext,
            rangeStart int32,
            rangeLength int32,
            rtl bool,
            script uint32,
            selected TypefaceLease,
            source[]VulkanTextGlyph,
            count int32
        ) {
            if ctx.ParagraphRuns != nil {
                ShapedParagraph.AppendLeaf(ref ctx, rangeStart, rangeLength, rtl, script, selected, source, count)
                return
            }
            appendGlyphRange(ref ctx, rangeStart, rangeLength, rtl, selected, source, count)
        }

        private func appendGlyphRange(
            ref ctx TextShapeContext,
            rangeStart int32,
            rangeLength int32,
            rtl bool,
            selected TypefaceLease,
            source[]VulkanTextGlyph,
            count int32
        ) {
            if count == 0 {
                return
            }
            let factor = ctx.Size / HbFixedScale
            let letterSpacing = ctx.LetterSpacing
            var boundaries List[int32]? = nil
            var sliceText string? = nil
            if letterSpacing != 0.0F {
                let text = ctx.Paragraph.Substring(rangeStart, rangeLength)
                sliceText = text
                boundaries = UnicodeGraphemes.Starts(
                    text,
                    ctx.Scratch.BeginGraphemeScalars(text.Length),
                    ctx.Scratch.BeginGlyphStarts(text.Length)
                )
            }
            let runs = ctx.LineRuns
            let glyphs[]?uint32 = runs != nil ? [count]uint32 : nil
            let points[]?TextPoint = runs != nil ? [count]TextPoint : nil
            let clusters[]?uint32 = runs != nil ? [count]uint32 : nil
            let base = ctx.Cursor + ctx.Extra
            var rawWidth = 0.0F
            var spacingCount int32 = 0
            if let bounds = boundaries {
                if ctx.HasCluster && boundaryContains(bounds, int32(source[0].Cluster)) {
                    spacingCount = 1
                }
            }
            var consumed = float32(spacingCount) * letterSpacing
            var localPrior uint32 = 0u
            var hasLocalPrior = false
            for i in 0 ... count {
                let glyph = source[i]
                if let bounds = boundaries {
                    if hasLocalPrior && glyph.Cluster != localPrior
                    && boundaryContains(bounds, int32(glyph.Cluster)) {
                        spacingCount++
                        consumed = consumed + letterSpacing
                    }
                    localPrior = glyph.Cluster
                    hasLocalPrior = true
                }
                let adv = MathF.Abs(float32(glyph.XAdvance) * factor)
                if let gArr = glyphs, let pArr = points, let cArr = clusters {
                    gArr[i] = glyph.GlyphId
                    cArr[i] = glyph.Cluster
                    pArr[i] = TextPoint(
                        base + consumed + float32(glyph.XOffset) * factor,
                        float32(glyph.YOffset) * factor
                    )
                }
                rawWidth = rawWidth + adv
                consumed = consumed + adv
            }
            let runSpacing = float32(spacingCount) * letterSpacing
            let runWidth = rawWidth + runSpacing
            if let outRuns = runs, let gArr = glyphs, let pArr = points, let cArr = clusters {
                let text = sliceText ?? ctx.Paragraph.Substring(rangeStart, rangeLength)
                let usedMetrics = MetricsFor(selected.Provider.Metrics, ctx.Size)
                ctx.Ascent = MathF.Min(ctx.Ascent, usedMetrics.Ascent)
                ctx.Descent = MathF.Max(ctx.Descent, usedMetrics.Descent)
                let runStart = rtl ? base + runWidth : base
                let runEnd = rtl ? base : base + runWidth
                outRuns.Add(
                    ShapedRun(
                        text,
                        selected.Family,
                        gArr,
                        pArr,
                        cArr,
                        rangeStart - ctx.LineStart,
                        rtl,
                        runStart,
                        runEnd,
                        selected.Duplicate()
                    )
                )
            }
            ctx.Cursor = ctx.Cursor + rawWidth
            ctx.Extra = ctx.Extra + runSpacing
            ctx.HasCluster = true
        }

        private func selectFallbackCandidates(
            ref ctx TextShapeContext,
            textStart int32,
            textLength int32,
            direction uint32,
            script uint32,
            primaryGlyphs[]VulkanTextGlyph,
            count int32,
            out selected[]int32
        ) List[int32] {
            let text = ctx.Paragraph.Substring(textStart, textLength)
            let boundaries = UnicodeGraphemes.Starts(
                text,
                ctx.Scratch.BeginGraphemeScalars(textLength),
                ctx.Scratch.BeginFallbackStarts(textLength)
            )
            let missing = [boundaries.Count]bool
            markMissingClusterSpans(primaryGlyphs, count, textLength, boundaries, missing)
            selected = [boundaries.Count]int32
            for i in 0 ... boundaries.Count {
                if missing[i] {
                    let start = boundaries[i]
                    let end = i + 1 < boundaries.Count ? boundaries[i + 1] : textLength
                    selected[i] = resolveFallbackClusterCandidate(
                        ref ctx,
                        textStart + start,
                        end - start,
                        direction,
                        script
                    )
                }
            }
            return boundaries
        }

        private func resolveFallbackClusterCandidate(
            ref ctx TextShapeContext,
            absStart int32,
            clusterLen int32,
            direction uint32,
            script uint32
        ) int32 {
            let candidates = ctx.FallbackCandidates
            let status = Rune.DecodeFromUtf16(
                ctx.Paragraph.AsSpan(absStart, clusterLen),
                out var rune,
                out var consumed
            )
            if status == System.Buffers.OperationStatus.Done && consumed == clusterLen {
                let cp = uint32(rune.Value)
                let fKey = FallbackGlyphCacheKey(
                    ctx.Families,
                    ctx.Weight,
                    ctx.Italic,
                    ctx.RegistryGeneration,
                    script,
                    cp
                )
                if fallbackGlyphCache.TryGetValue(fKey, out var cachedCandidate)
                && cachedCandidate >= 0 && cachedCandidate < candidates.Count {
                    return cachedCandidate
                }
                var foundCandidate int32 = 0
                for c in 1 ... candidates.Count {
                    if candidates[c].Provider.TryGetNominalGlyph(cp, out var glyphId) && glyphId != 0u {
                        foundCandidate = c
                        break
                    }
                }
                if fallbackGlyphCache.Count >= MaxFallbackCacheEntries {
                    lock (fallbackCacheEvictLock) {
                        if fallbackGlyphCache.Count >= MaxFallbackCacheEntries {
                            var evict = false
                            for entry in fallbackGlyphCache {
                                if evict {
                                    fallbackGlyphCache.TryRemove(entry.Key, out _)
                                }
                                evict = !evict
                            }
                        }
                    }
                }
                fallbackGlyphCache.TryAdd(fKey, foundCandidate)
                return foundCandidate
            }
            for candidate in 1 ... candidates.Count {
                let shaped = ShapeProviderSlice(
                    ctx.Paragraph,
                    absStart,
                    clusterLen,
                    candidates[candidate].Provider,
                    direction,
                    script,
                    ctx.Language
                )
                if HasUsableGlyphs(shaped.Workspace.GlyphBuffer, shaped.Count) {
                    return candidate
                }
            }
            return 0
        }

        internal func TryShapeWithCache(
            paragraph string,
            itemOffset int32,
            itemLength int32,
            lease TypefaceLease,
            direction uint32,
            script uint32,
            language string
        ) CachedShapedRun? {
            if itemLength <= 0 || itemLength > RunShapeCacheMaxChars
            || !IsIsolatedForRunCache(paragraph, itemOffset, itemLength) {
                return nil
            }
            let lang = language ?? ""
            let lookupKey = RunShapeCacheKey{
                FaceId: lease.FaceId,
                Direction: direction,
                Script: script,
                Language: lang,
                Text: paragraph,
                Offset: itemOffset,
                Length: itemLength,
            }
            lock (runCacheLock) {
                if runCacheMap.TryGetValue(lookupKey, out var existing) {
                    MoveRunCacheNodeToHead(existing)
                    runCacheHits++
                    return existing.Entry
                }
                runCacheMisses++
            }
            let shaped = ShapeProviderSlice(
                paragraph,
                itemOffset,
                itemLength,
                lease.Provider,
                direction,
                script,
                language
            )
            let count = shaped.Count
            let glyphs = [count]VulkanTextGlyph
            if count != 0 {
                Array.Copy(shaped.Workspace.GlyphBuffer, glyphs, count)
            }
            let byteSize = CachedRunBaseBytes + int64(itemLength) * 2L + int64(count) * CachedGlyphStrideBytes
            let entry = CachedShapedRun(glyphs, byteSize)
            if byteSize > MaxRunShapeCacheBytes / 2L {
                return entry
            }
            let sliceText = itemOffset == 0 && itemLength == paragraph.Length
            ? paragraph : paragraph.Substring(itemOffset, itemLength)
            let storeKey = RunShapeCacheKey{
                FaceId: lease.FaceId,
                Direction: direction,
                Script: script,
                Language: lang,
                Text: sliceText,
                Offset: 0,
                Length: sliceText.Length,
            }
            lock (runCacheLock) {
                if runCacheMap.TryGetValue(storeKey, out var raceExisting) {
                    MoveRunCacheNodeToHead(raceExisting)
                    return raceExisting.Entry
                }
                while runCacheBytes + byteSize > MaxRunShapeCacheBytes && runCacheTail != nil {
                    let retired = runCacheTail!!
                    RemoveRunCacheNode(retired)
                    runCacheMap.Remove(retired.Key)
                    runCacheBytes = runCacheBytes - retired.Entry.ByteSize
                    runCacheEvictions++
                }
                let created = RunShapeCacheNode{Key: storeKey, Entry: entry}
                AddRunCacheNodeToHead(created)
                runCacheMap.Add(storeKey, created)
                runCacheBytes = runCacheBytes + byteSize
                return entry
            }
        }

        private func IsIsolatedForRunCache(paragraph string, offset int32, length int32) bool {
            let beforeOk = offset == 0 || Char.IsWhiteSpace(paragraph[offset - 1])
            if !beforeOk {
                return false
            }
            let end = offset + length
            return end == paragraph.Length || Char.IsWhiteSpace(paragraph[end])
        }

        private func AddRunCacheNodeToHead(node RunShapeCacheNode) {
            node.Prev = nil
            node.Next = runCacheHead
            if let head = runCacheHead {
                head.Prev = node
            }
            runCacheHead = node
            if runCacheTail == nil {
                runCacheTail = node
            }
        }

        private func RemoveRunCacheNode(node RunShapeCacheNode) {
            if let p = node.Prev {
                p.Next = node.Next
            } else {
                runCacheHead = node.Next
            }
            if let n = node.Next {
                n.Prev = node.Prev
            } else {
                runCacheTail = node.Prev
            }
            node.Prev = nil
            node.Next = nil
        }

        private func MoveRunCacheNodeToHead(node RunShapeCacheNode) {
            if Object.ReferenceEquals(runCacheHead, node) {
                return
            }
            RemoveRunCacheNode(node)
            AddRunCacheNodeToHead(node)
        }

        internal func ShapeProviderSlice(
            paragraph string,
            itemOffset int32,
            itemLength int32,
            provider VulkanTextProvider,
            direction uint32,
            script uint32,
            language string
        )
        TextProviderShapeResult {
            if FrameRecorder.Current != nil {
                FrameWorkCounters.ShapeCalls++
            }
            let options = VulkanTextShapingOptions{
                Direction: direction,
                Script: script,
                Language: language == "" ? nil : language,
                ClusterLevel: 0u,
                Flags: 0u,
                Features: nil,
            }
            var workspace = ShapingWorkspace(0)
            var providerResult = provider.ShapeInto(paragraph, itemOffset, itemLength, options, workspace)
            if providerResult.Status == VulkanTextProviderAbi.CapacityExceeded {
                workspace = ShapingWorkspace(providerResult.Required)
                providerResult = provider.ShapeInto(paragraph, itemOffset, itemLength, options, workspace)
            }
            if providerResult.Status != VulkanTextProviderAbi.Success {
                throw InvalidOperationException("Vulkan text shaping failed")
            }
            if providerResult.Count < 0 || providerResult.Count != workspace.GlyphCount {
                throw InvalidOperationException("Vulkan text shaping output is invalid")
            }
            return TextProviderShapeResult(workspace, providerResult.Count)
        }

        private func HasMissingGlyphs(source[]VulkanTextGlyph, count int32) bool {
            for i in 0 ... count {
                if source[i].GlyphId == 0u {
                    return true
                }
            }
            return false
        }

        private func HasUsableGlyphs(source[]VulkanTextGlyph, count int32) bool {
            if count == 0 {
                return false
            }
            for i in 0 ... count {
                if source[i].GlyphId == 0u {
                    return false
                }
            }
            return true
        }

        private func markMissingClusterSpans(
            source[]VulkanTextGlyph,
            count int32,
            textLength int32,
            boundaries List[int32],
            missing[]bool
        ) {
            if count == 0 || boundaries.Count == 0 {
                return
            }
            let ascending = count == 1 || source[0].Cluster <= source[count - 1].Cluster
            let step = ascending ? 1 : -1
            var g = ascending ? 0 : count - 1
            var bIdx int32 = 0
            var prevCluster int32 = -1
            var monotonic = true
            while g >= 0 && g < count {
                let clusterStart = int32(source[g].Cluster)
                if clusterStart < prevCluster {
                    monotonic = false
                }
                var hasMissing = false
                while g >= 0 && g < count && int32(source[g].Cluster) == clusterStart {
                    if source[g].GlyphId == 0u {
                        hasMissing = true
                    }
                    g = g + step
                }
                if hasMissing && clusterStart >= 0 && clusterStart < textLength {
                    var clusterEnd = g >= 0 && g < count ? int32(source[g].Cluster) : textLength
                    if !monotonic || clusterEnd <= clusterStart {
                        clusterEnd = textLength
                        for idx in 0 ... count {
                            let candidate = int32(source[idx].Cluster)
                            if candidate > clusterStart && candidate < clusterEnd {
                                clusterEnd = candidate
                            }
                        }
                        bIdx = 0
                    }
                    while bIdx < boundaries.Count {
                        let bEnd = bIdx + 1 < boundaries.Count ? boundaries[bIdx + 1] : textLength
                        if bEnd > clusterStart {
                            break
                        }
                        bIdx++
                    }
                    var mark = bIdx
                    while mark < boundaries.Count && boundaries[mark] < clusterEnd {
                        missing[mark] = true
                        mark++
                    }
                }
                prevCluster = clusterStart
            }
        }

        private func boundaryContains(boundaries List[int32], value int32) bool ->
        boundaries.BinarySearch(value) >= 0

        internal func MetricsFor(metrics VulkanHarfBuzzMetrics, size float32) TextFontMetrics {
            if metrics.UnitsPerEm == 0u {
                throw InvalidOperationException("HarfBuzz font UPEM is zero")
            }
            let scale = size / float32(metrics.UnitsPerEm)
            return TextFontMetrics(-float32(metrics.Ascender) * scale, -float32(metrics.Descender) * scale)
        }

        private func ShapingWorkspace(required int32) VulkanTextShapingWorkspace {
            if required < 0 || required > VulkanTextShapingWorkspace.MaxGlyphCapacity {
                throw InvalidOperationException("Vulkan text shaping output exceeds workspace capacity")
            }
            if required > ShapingWorkspaceRetainedCapacity {
                return VulkanTextShapingWorkspace(required)
            }
            if let current = shapingWorkspace {
                if current.GlyphCapacity >= required {
                    return current
                }
                var capacity = Math.Max(InitialWorkspaceCapacity, current.GlyphCapacity)
                while capacity < required {
                    capacity = Math.Min(ShapingWorkspaceRetainedCapacity, capacity * 2)
                }
                shapingWorkspace = VulkanTextShapingWorkspace(capacity)
                return shapingWorkspace!!
            }
            shapingWorkspace = VulkanTextShapingWorkspace(Math.Max(InitialWorkspaceCapacity, required))
            return shapingWorkspace!!
        }

        internal func ScriptRunsFor(paragraph string, owner UnicodeTextAnalysisScratch) List[UnicodeScriptRun] {
            if let runs = scriptRuns {
                if Object.ReferenceEquals(scriptText, paragraph) {
                    return runs
                }
            }
            let scratch = owner.Rent(paragraph.Length)
            try {
                let runs = List[UnicodeScriptRun](UnicodeScripts.Resolve(paragraph, scratch))
                scriptText = paragraph
                scriptRuns = runs
                return runs
            } finally {
                owner.Return(scratch)
            }
        }

        internal func firstScriptRun(runs List[UnicodeScriptRun], offset int32) int32 {
            var low int32 = 0
            var high = runs.Count
            while low < high {
                let middle = low + (high - low) / 2
                if runs[middle].Start + runs[middle].Length <= offset {
                    low = middle + 1
                } else {
                    high = middle
                }
            }
            return low
        }

        internal func AnalysisScratch() UnicodeTextAnalysisScratch {
            textAnalysisScratch ??= UnicodeTextAnalysisScratch()
            return textAnalysisScratch!!
        }

        private func validateRange(paragraph string, start int32, length int32, direction int32) {
            if paragraph == nil {
                throw ArgumentNullException("paragraph")
            }
            if start < 0 {
                throw ArgumentOutOfRangeException("start")
            }
            if length < 0 || start > paragraph.Length - length {
                throw ArgumentOutOfRangeException("length")
            }
            if direction < DirectionAuto || direction > DirectionRtl {
                throw ArgumentOutOfRangeException("direction")
            }
        }

        private func ResolveBidi(text string, direction int32) BidiResolution {
            if text == nil {
                throw ArgumentNullException("text")
            }
            if text.Length == 0 {
                return if direction == DirectionRtl {
                    BidiResolution.Rtl
                } else {
                    BidiResolution.Ltr
                }
            }
            if !RequiresBidi(text, direction) {
                return BidiResolution.Ltr
            }
            let defaultLevel = direction == DirectionLtr ? Unicode.Bidi.Level.Ltr()
            : direction == DirectionRtl ? Unicode.Bidi.Level.Rtl() : nil
            let info = Unicode.Bidi.BidiInfo.New(text, defaultLevel)
            return BidiResolution(info, info.Paragraphs.Count != 0 && info.Paragraphs[0].Level.IsRtl())
        }

        private func RequiresBidi(text string, direction int32) bool {
            if direction == DirectionRtl {
                return text.Length != 0
            }
            var hasCandidate = false
            for ch in text {
                if ch >= BidiFirstRtlChar {
                    hasCandidate = true
                    break
                }
            }
            if !hasCandidate {
                return false
            }
            for rune in text.EnumerateRunes() {
                if rune.Value < BidiFirstRtlCodepoint {
                    continue
                }
                switch Unicode.Bidi.CharData.BidiClass(rune) {
                    case Unicode
                        .Bidi
                        .BidiClass
                        .AL,
                    Unicode
                        .Bidi
                        .BidiClass
                        .AN,
                    Unicode
                        .Bidi
                        .BidiClass
                        .FSI,
                    Unicode
                        .Bidi
                        .BidiClass
                        .LRE,
                    Unicode
                        .Bidi
                        .BidiClass
                        .LRI,
                    Unicode
                        .Bidi
                        .BidiClass
                        .LRO,
                    Unicode
                        .Bidi
                        .BidiClass
                        .PDF,
                    Unicode
                        .Bidi
                        .BidiClass
                        .PDI,
                    Unicode
                        .Bidi
                        .BidiClass
                        .R,
                    Unicode
                        .Bidi
                        .BidiClass
                        .RLE,
                    Unicode
                        .Bidi
                        .BidiClass
                        .RLI,
                    Unicode
                        .Bidi
                        .BidiClass
                        .RLO {
                        return true
                    }
                    case _ { }
                }
            }
            return false
        }

        private func tryLeaseLocked(key TextPrimaryFaceKey) TypefaceLease? {
            if PrimaryFaces.TryGetValue(key, out var cached) {
                return cached.Lease()
            }
            if LivePrimaryFaces.TryGetValue(key, out var weak) && weak.TryGetTarget(out var live) {
                if let retainedLease = live.TryLease() {
                    return retainedLease
                }
                LivePrimaryFaces.Remove(key)
            }
            return nil
        }

        internal func ResolveCachedPrimary(
            families string,
            weight int32,
            italic bool,
            registryGeneration uint64 = 0uL
        ) TypefaceLease {
            let effectiveGen = registryGeneration == 0uL ? FontRegistry.Generation : registryGeneration
            let key = TextPrimaryFaceKey(families, weight, italic, effectiveGen)
            lock (PrimaryFacesLock) {
                if let existing = tryLeaseLocked(key) {
                    return existing
                }
            }
            let selection = ResolvePrimary(families, weight, italic)
            var evicted List[TypefaceResource]?
            var uncached TypefaceResource?
            var lease TypefaceLease
            lock (PrimaryFacesLock) {
                if let existing = tryLeaseLocked(key) {
                    return existing
                }
                for entry in LivePrimaryFaces {
                    if !entry.Value.TryGetTarget(out var retained) || retained.IsDisposed {
                        LivePrimaryFaces.Remove(entry.Key)
                    }
                }
                let resource = CreateTypefaceResource(selection, weight)
                if resource.HeapByteSize > PrimaryFaceCacheByteBudget {
                    lease = resource.Lease()
                    uncached = resource
                    LivePrimaryFaces[key] = WeakReference[TypefaceResource](resource)
                } else {
                    PrimaryFaces.Add(key, resource)
                    PrimaryFaceOrder.Enqueue(key)
                    primaryFaceCacheBytes = primaryFaceCacheBytes + resource.HeapByteSize
                    while PrimaryFaceOrder.Count > PrimaryFaceCacheCapacity
                    || primaryFaceCacheBytes > PrimaryFaceCacheByteBudget {
                        let oldKey = PrimaryFaceOrder.Dequeue()
                        if PrimaryFaces.Remove(oldKey, out var removed) {
                            primaryFaceCacheBytes = primaryFaceCacheBytes - removed.HeapByteSize
                            LivePrimaryFaces[oldKey] = WeakReference[TypefaceResource](removed)
                            evicted = evicted ?? List[TypefaceResource]()
                            evicted.Add(removed)
                        }
                    }
                    lease = resource.Lease()
                }
            }
            if let value = uncached {
                value.Release()
            }
            if let values = evicted {
                for value in values {
                    value.Release()
                }
            }
            PreloadFallbacks(families, weight, italic, lease.Family)
            return lease
        }

        private func PreloadFallbacks(families string, weight int32, italic bool, primaryFamily string) {
            if families.IndexOf(',') < 0 {
                return
            }
            let primaryName = normalizeFamily(primaryFamily)
            lock PrimaryFacesLock {
                if pendingFallbackPreloads >= PrimaryFaceCacheCapacity {
                    return
                }
                pendingFallbackPreloads++
                fallbackPreload = fallbackPreload.ContinueWith(
                    (previous Task) -> {
                        try {
                            for name in SplitFamilies(families) {
                                if normalizeFamily(name) == primaryName {
                                    continue
                                }
                                using let face = ResolveCachedPrimary(name, weight, italic)
                            }
                        } finally {
                            lock PrimaryFacesLock {
                                pendingFallbackPreloads--
                            }
                        }
                    },
                    TaskScheduler.Default
                )
            }
        }

        private func CreateTypefaceResource(selection TextFontSelection, weight int32) TypefaceResource {
            if let registration = selection.Registration {
                return TypefaceResource(
                    selection.Family,
                    registration.Bytes,
                    registration.FaceIndex,
                    registration.Variations,
                    registration.SourceId,
                    weight
                )
            }
            guard let path = selection.Path else {
                throw InvalidOperationException("System font selection has no path")
            }
            guard let recorder = FrameRecorder.Current else {
                return TypefaceResource(selection.Family, FontData.FromPath(path), 0u, nil, 0uL, weight)
            }
            let start = Stopwatch.GetTimestamp()
            var bytes FontData
            try {
                bytes = FontData.FromPath(path)
            } catch (error Exception) {
                recorder.ResourceDuration(FrameResourceKind.Font, 0uL, "font.read", start, result: -1)
                rethrow
            }
            let end = Stopwatch.GetTimestamp()
            let id = recorder.ManagedResource(bytes)
            recorder.Resource(
                FrameResourceKind.Font,
                id,
                VulkanDiagnosticEventIds.ResourceCreate,
                "font.mapping",
                name: path,
                bytes: uint64(bytes.Length)
            )
            recorder.ResourceDuration(
                FrameResourceKind.Font,
                id,
                "font.read",
                start,
                bytes: uint64(bytes.Length),
                end: end
            )
            return TypefaceResource(selection.Family, bytes, 0u, nil, 0uL, weight)
        }

        internal func ProfileResources(recorder FrameRecorder) {
            lock PrimaryFacesLock {
                for resource in PrimaryFaces.Values {
                    resource.Profile(recorder)
                }
                for weak in LivePrimaryFaces.Values {
                    if weak.TryGetTarget(out var live) {
                        live.Profile(recorder)
                    }
                }
            }
        }

        private func tryAppendFallbackCandidate(
            name string,
            weight int32,
            italic bool,
            familiesSeen List[string],
            result List[TypefaceLease]
        ) {
            if result.Count >= MaxFallbackCandidates {
                return
            }
            let normalized = normalizeFamily(name)
            for previous in familiesSeen {
                if previous == normalized {
                    return
                }
            }
            guard let resolved = tryResolveFamily(name, weight, italic) else {
                return
            }
            if let path = resolved.Path {
                for existing in result {
                    if String.Equals(existing.Resource.Path, path, StringComparison.Ordinal) {
                        familiesSeen.Add(normalized)
                        return
                    }
                }
            }
            let candidate = ResolveCachedPrimary(name, weight, italic)
            if candidate.IsRegistered || normalizeFamily(candidate.Family) == normalized {
                result.Add(candidate)
                familiesSeen.Add(normalized)
            } else {
                candidate.Dispose()
            }
        }

        internal func ResolveFallbackCandidates(families string, weight int32, italic bool, primary TypefaceLease) List[
            TypefaceLease
        ] {
            let result = List[TypefaceLease]()
            result.Add(primary.Duplicate())
            try {
                let familiesSeen = List[string]()
                familiesSeen.Add(normalizeFamily(primary.Family))
                for name in SplitFamilies(families) {
                    tryAppendFallbackCandidate(name, weight, italic, familiesSeen, result)
                }
                let systemFallbacks = if OperatingSystem.IsWindows() {
                    []string{
                        "Yu Gothic",
                        "Malgun Gothic",
                        "Microsoft YaHei",
                        "Microsoft JhengHei",
                        "MS Gothic",
                        "Segoe UI Emoji"
                    }
                } else if OperatingSystem.IsMacOS() {
                    []string{"Hiragino Sans", "Apple SD Gothic Neo", "PingFang", "STHeiti", "Apple Color Emoji"}
                } else {
                    []string{
                        "Noto Sans CJK",
                        "Noto Sans JP",
                        "Noto Sans KR",
                        "Noto Sans SC",
                        "Noto Sans TC",
                        "Droid Sans Fallback",
                        "Noto Color Emoji"
                    }
                }
                for fallback in systemFallbacks {
                    let isEmoji = fallback.EndsWith("Emoji", StringComparison.Ordinal)
                    tryAppendFallbackCandidate(
                        fallback,
                        isEmoji ? NormalFontWeight : weight,
                        !isEmoji && italic,
                        familiesSeen,
                        result
                    )
                }
                return result
            } catch (error Exception) {
                for lease in result {
                    lease.Dispose()
                }
                rethrow
            }
        }

        private func tryResolveFamily(name string, weight int32, italic bool) TextFontSelection? {
            if let found = FontRegistry.Resolve(name, weight, italic) {
                return TextFontSelection(found.Family, nil, found)
            }
            if let found = SystemFontResolvers.Current().Find(name, weight, italic) {
                return TextFontSelection(name, found, nil)
            }
            return nil
        }

        private func ResolvePrimary(families string, weight int32, italic bool) TextFontSelection {
            for name in SplitFamilies(families) {
                if let found = tryResolveFamily(name, weight, italic) {
                    return found
                }
            }
            if let found = tryResolveFamily("sans-serif", weight, italic) {
                return found
            }
            if let fallback = FontRegistry.ResolveFallback() {
                return TextFontSelection(fallback.Family, nil, fallback)
            }
            throw InvalidOperationException("No Vulkan text font file could be resolved")
        }

        private func SplitFamilies(families string)[]string {
            if families == nil || families.Trim().Length == 0 {
                return [1]string{"sans-serif"}
            }
            lock (PrimaryFacesLock) {
                if FamilySplitCache.TryGetValue(families, out var cached) {
                    return cached
                }
                let split = families.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries)
                if FamilySplitCache.Count >= MaxFamilySplitCacheEntries {
                    let toRemove = List[string](MaxFamilySplitCacheEntries / 2)
                    var evict = false
                    for key in FamilySplitCache.Keys {
                        if evict {
                            toRemove.Add(key)
                        }
                        evict = !evict
                    }
                    for key in toRemove {
                        FamilySplitCache.Remove(key)
                    }
                }
                FamilySplitCache.Add(families, split)
                return split
            }
        }

        private func normalizeFamily(value string) string -> value.Trim().ToLowerInvariant()
    }
}

internal sealed class BidiResolution {
    shared {
        internal let Ltr BidiResolution = BidiResolution(nil, false)
        internal let Rtl BidiResolution = BidiResolution(nil, true)
    }

    internal prop Info Unicode.Bidi.BidiInfo? {
        get;
        set;
    }
    internal prop RightToLeft bool {
        get;
        set;
    }

    internal init(info Unicode.Bidi.BidiInfo?, rightToLeft bool) {
        Info = info
        RightToLeft = rightToLeft
    }
}
