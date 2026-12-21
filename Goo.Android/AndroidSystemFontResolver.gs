package Goo.Android

import Goo
import System
import System.Collections.Generic
import System.IO
import System.Runtime.InteropServices
import System.Text

internal unsafe sealed class AndroidSystemFontResolver : IPlatformSystemFontResolver {
    private data struct IterFontEntry(
        Path string,
        Stem string,
        FaceIndex uint32,
        Weight int32,
        Italic bool
    ) { }

    private let gate object = Object()
    private let familyCache Dictionary[(string, int32, bool), SystemFontMatch?] =
        Dictionary[(string, int32, bool), SystemFontMatch?]()
    private let fallbackCache Dictionary[(int32, string, int32, bool, string), SystemFontMatch?] =
        Dictionary[(int32, string, int32, bool, string), SystemFontMatch?]()
    private var matcher nint
    private var matcherFailed bool
    private var iterEntries ([]IterFontEntry)?

    shared {
        internal let Instance AndroidSystemFontResolver = AndroidSystemFontResolver()

        internal func Install() {
            if SystemFontResolvers.PlatformResolver == nil {
                SystemFontResolvers.PlatformResolver = Instance
            }
        }

        @DllImport("android", EntryPoint: "AFontMatcher_create")
        private func AFontMatcher_create() nint;
        @DllImport("android", EntryPoint: "AFontMatcher_destroy")
        private func AFontMatcher_destroy(matcher nint);
        @DllImport("android", EntryPoint: "AFontMatcher_setStyle")
        private func AFontMatcher_setStyle(matcher nint, weight uint16, italic uint8);
        @DllImport("android", EntryPoint: "AFontMatcher_setLocales")
        private func AFontMatcher_setLocales(matcher nint, languageTags *uint8);
        @DllImport("android", EntryPoint: "AFontMatcher_match")
        private func AFontMatcher_match(
            matcher nint,
            familyName *uint8,
            text *uint16,
            textLength uint32,
            runLengthOut *uint32
        ) nint;
        @DllImport("android", EntryPoint: "AFont_close")
        private func AFont_close(font nint);
        @DllImport("android", EntryPoint: "AFont_getFontFilePath")
        private func AFont_getFontFilePath(font nint) nint;
        @DllImport("android", EntryPoint: "AFont_getCollectionIndex")
        private func AFont_getCollectionIndex(font nint) nuint;
        @DllImport("android", EntryPoint: "AFont_getWeight")
        private func AFont_getWeight(font nint) uint16;
        @DllImport("android", EntryPoint: "AFont_isItalic")
        private func AFont_isItalic(font nint) uint8;
        @DllImport("android", EntryPoint: "ASystemFontIterator_open")
        private func ASystemFontIterator_open() nint;
        @DllImport("android", EntryPoint: "ASystemFontIterator_close")
        private func ASystemFontIterator_close(iterator nint);
        @DllImport("android", EntryPoint: "ASystemFontIterator_next")
        private func ASystemFontIterator_next(iterator nint) nint;
    }

    public func Find(family string, weight int32, italic bool) SystemFontMatch? {
        let norm = normalize(family)
        let w = Math.Clamp(weight, 100, 900)
        let key = (norm, w, italic)
        lock gate {
            if familyCache.TryGetValue(key, out var cached) { return cached }
            var found SystemFontMatch? = nil
            if norm == "" || norm == "sansserif" || norm == "sans" || norm == "systemui" {
                found = matchTextLocked("sans-serif", []uint16{ uint16(0x0041) }, w, italic, "")
            } else if norm == "serif" {
                found = matchTextLocked("serif", []uint16{ uint16(0x0041) }, w, italic, "")
            } else if norm == "monospace" || norm == "mono" {
                found = matchTextLocked("monospace", []uint16{ uint16(0x0041) }, w, italic, "")
            } else if norm == "emoji" {
                found = matchTextLocked("sans-serif", []uint16{ uint16(0xD83D), uint16(0xDE00) }, 400, false, "")
            } else {
                found = findByIteratorLocked(norm, w, italic)
            }
            familyCache[key] = found
            return found
        }
    }

    public func MatchFallback(
        text ReadOnlySpan[char],
        family string,
        weight int32,
        italic bool,
        language string
    ) SystemFontMatch? {
        if text.Length == 0 { return nil }
        let generic = genericFamilyFor(family)
        let w = Math.Clamp(weight, 100, 900)
        let lang = language ?? ""
        let single = Rune.DecodeFromUtf16(text, out var rune, out var consumed)
            == System.Buffers.OperationStatus.Done && consumed == text.Length
        let cacheKey = (single ? rune.Value : -1, generic, w, italic, lang)
        lock gate {
            if single && fallbackCache.TryGetValue(cacheKey, out var cached) { return cached }
            let buf = [text.Length]uint16
            for i in 0 ... text.Length { buf[i] = uint16(text[i]) }
            let matched = matchTextLocked(generic, buf, w, italic, lang)
            if single {
                if fallbackCache.Count >= 1024 { fallbackCache.Clear() }
                fallbackCache[cacheKey] = matched
            }
            return matched
        }
    }

    internal func ClearCache() {
        lock gate {
            familyCache.Clear()
            fallbackCache.Clear()
        }
    }

    private func ensureMatcherLocked() nint {
        if matcher != nint(0) || matcherFailed { return matcher }
        try {
            matcher = AFontMatcher_create()
            if matcher == nint(0) { matcherFailed = true }
        } catch (_ Exception) {
            matcherFailed = true
            matcher = nint(0)
        }
        return matcher
    }

    private func matchTextLocked(
        genericFamily string,
        utf16 []uint16,
        weight int32,
        italic bool,
        language string
    ) SystemFontMatch? {
        let m = ensureMatcherLocked()
        if m == nint(0) || utf16.Length == 0 { return nil }
        let famBytes = toUtf8Z(genericFamily)
        let langBytes = toUtf8Z(language)
        AFontMatcher_setStyle(m, uint16(weight), italic ? uint8(1) : uint8(0))
        fixed langPtr *uint8 = langBytes {
            AFontMatcher_setLocales(m, langPtr)
        }
        var font = nint(0)
        fixed famPtr *uint8 = famBytes {
            fixed textPtr *uint16 = utf16 {
                var runLen uint32 = 0u
                font = AFontMatcher_match(m, famPtr, textPtr, uint32(utf16.Length), &runLen)
            }
        }
        if font == nint(0) { return nil }
        try {
            let pathPtr = AFont_getFontFilePath(font)
            if pathPtr == nint(0) { return nil }
            let path = Marshal.PtrToStringUTF8(pathPtr)
            if path == nil || path.Length == 0 { return nil }
            let faceIdx = uint32(AFont_getCollectionIndex(font))
            return SystemFontMatch(path, faceIdx)
        } finally {
            AFont_close(font)
        }
    }

    private func findByIteratorLocked(normFamily string, weight int32, italic bool) SystemFontMatch? {
        let list = loadIteratorEntriesLocked()
        var best SystemFontMatch? = nil
        var bestScore = Int32.MinValue
        for e in list {
            if !e.Stem.Contains(normFamily, StringComparison.Ordinal) { continue }
            let exact = e.Stem == normFamily ? 2000 : 1000
            let score = exact - Math.Abs(weight - e.Weight) - (italic == e.Italic ? 0 : 1000)
            if best == nil || score > bestScore {
                best = SystemFontMatch(e.Path, e.FaceIndex)
                bestScore = score
            }
        }
        return best
    }

    private func loadIteratorEntriesLocked() []IterFontEntry {
        if let existing = iterEntries { return existing }
        let items = List[IterFontEntry]()
        var iter = nint(0)
        try {
            iter = ASystemFontIterator_open()
            if iter != nint(0) {
                while true {
                    let font = ASystemFontIterator_next(iter)
                    if font == nint(0) { break }
                    try {
                        let pathPtr = AFont_getFontFilePath(font)
                        if pathPtr != nint(0) {
                            if let path = Marshal.PtrToStringUTF8(pathPtr) && path.Length != 0 {
                                let stem = normalize(Path.GetFileNameWithoutExtension(path))
                                let faceIdx = uint32(AFont_getCollectionIndex(font))
                                let w = Math.Clamp(int32(AFont_getWeight(font)), 100, 900)
                                let it = AFont_isItalic(font) != uint8(0)
                                items.Add(IterFontEntry(path, stem, faceIdx, w, it))
                            }
                        }
                    } finally {
                        AFont_close(font)
                    }
                }
            }
        } catch (_ Exception) { }
        finally {
            if iter != nint(0) { ASystemFontIterator_close(iter) }
        }
        let arr = items.ToArray()
        iterEntries = arr
        return arr
    }

    private func genericFamilyFor(families string) string {
        if families == nil || families.Length == 0 { return "sans-serif" }
        let first = families.Split(',')[0]
        let norm = normalize(first)
        if norm == "serif" { return "serif" }
        if norm == "monospace" || norm == "mono" { return "monospace" }
        return "sans-serif"
    }

    private func normalize(value string) string ->
        value.Trim().ToLowerInvariant().Replace(" ", "").Replace("-", "").Replace("_", "")

    private func toUtf8Z(value string) []uint8 {
        let len = Encoding.UTF8.GetByteCount(value)
        let bytes = [len + 1]uint8
        if len > 0 { Encoding.UTF8.GetBytes(value, 0, value.Length, bytes, 0) }
        bytes[len] = uint8(0)
        return bytes
    }
}
