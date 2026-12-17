package Goo

import System
import System.Globalization

internal shared class TextSelectionRanges {
  internal func Word(document TextDocument, offset int32) TextRange {
    if document.Length == 0 { return TextRange{} }
    var clamped = Math.Clamp(offset, 0, document.Length - 1)
    if isSplitSurrogate(document.SnapshotRoot().Text, clamped) { clamped-- }
    let line = document.GetLineIndex(clamped)
    let content = document.GetLineRange(line)
    if clamped >= content.End {
      let fullEnd = line + 1 < document.LineCount ? document.GetLineRange(line + 1).Start : document.Length
      return TextRange(content.End, fullEnd - content.End)
    }
    let local = Word(document.GetText(content), clamped - content.Start)
    return TextRange(content.Start + local.Start, local.Length)
  }

  internal func Word(text string, offset int32) TextRange {
    if text.Length == 0 { return TextRange{} }
    let starts = UnicodeGraphemes.Starts(text)
    var idx = Array.BinarySearch(starts, Math.Clamp(offset, 0, text.Length - 1))
    if idx < 0 { idx = ~idx - 1 }
    let kind = wordClass(text, starts[idx])
    var (first, last) = (idx, idx + 1)
    if kind != 4 {
      while first > 0 && wordClass(text, starts[first - 1]) == kind { first-- }
      while last < starts.Length && wordClass(text, starts[last]) == kind { last++ }
    }
    return TextRange(starts[first], (last < starts.Length ? starts[last] : text.Length) - starts[first])
  }

  internal func Line(document TextDocument, offset int32) TextRange {
    let line = document.GetLineIndex(offset)
    let start = document.GetLineRange(line).Start
    let end = line + 1 < document.LineCount ? document.GetLineRange(line + 1).Start : document.Length
    return TextRange(start, end - start)
  }

  internal func Extend(origin TextRange, target TextRange) TextSelection {
    let back = target.Start < origin.Start
    return TextSelection(
      TextPosition(back ? origin.End : origin.Start, back ? TextAffinity.Downstream : TextAffinity.Upstream),
      TextPosition(back ? target.Start : Math.Max(origin.End, target.End),
        back ? TextAffinity.Upstream : TextAffinity.Downstream))
  }

  internal func IsWord(text string, offset int32) bool -> wordClass(text, offset) == 0

  private func wordClass(text string, offset int32) int32 {
    if text[offset] is '\r' or '\n' { return 4 }
    if Char.IsWhiteSpace(text, offset) { return 1 }
    let cat = CharUnicodeInfo.GetUnicodeCategory(text, offset)
    if Char.IsLetterOrDigit(text, offset) || cat is UnicodeCategory.ConnectorPunctuation
      or UnicodeCategory.NonSpacingMark or UnicodeCategory.SpacingCombiningMark { return 0 }
    return Char.IsPunctuation(text, offset) ? 2 : 3
  }
}
