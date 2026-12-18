package Goo

import System
import System.Collections.Generic

internal func rebaseTextPosition(position TextPosition, changes IReadOnlyList[TextChange]) TextPosition {
  var delta = 0
  for c in changes {
    let start = c.Range.Start
    let end = c.Range.End
    let ins = c.InsertedText.Length
    if position.Offset < start { continue }
    if position.Offset > end {
      delta += ins - c.Range.Length
      continue
    }
    let after = (position.Offset == end && c.Range.Length != 0) || position.Affinity == TextAffinity.Downstream
    return TextPosition(start + delta + (after ? ins : 0), position.Affinity)
  }
  return TextPosition(position.Offset + delta, position.Affinity)
}

internal func rebaseTextRange(textRange TextRange, changes IReadOnlyList[TextChange]) TextRange {
  let start = rebaseTextPosition(TextPosition(textRange.Start, TextAffinity.Upstream), changes).Offset
  let end = rebaseTextPosition(TextPosition(textRange.End, TextAffinity.Downstream), changes).Offset
  return TextRange(start, Math.Max(0, end - start))
}

internal func textRangeFullyDeleted(textRange TextRange, changes IReadOnlyList[TextChange]) bool {
  if textRange.Length == 0 { return false }
  let targetEnd = textRange.End
  var covered = textRange.Start
  for c in changes {
    if c.Range.Start >= targetEnd { break }
    if c.Range.End <= covered { continue }
    if c.Range.Start > covered { return false }
    covered = Math.Min(c.Range.End, targetEnd)
    if covered == targetEnd { return true }
  }
  return false
}
