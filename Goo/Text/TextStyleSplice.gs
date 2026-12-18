package Goo

import System
import System.Collections.Generic

internal func spliceTextStyles(
  existing IReadOnlyList[TextStyleRange], replaced TextRange,
  text string, inserted IReadOnlyList[TextStyleRange]
) IReadOnlyList[TextStyleRange] {
  let (result, end, delta) = (List[TextStyleRange](), replaced.End, text.Length - replaced.Length)
  let suffix = ":" + Guid.NewGuid().ToString("N")
  for span in existing {
    let r = span.Range
    if r.End <= replaced.Start { result.Add(span) }
    else if r.Start >= end {
      result.Add(TextStyleRange(TextRange(r.Start + delta, r.Length), span.Style, span.Key))
    } else {
      if r.Start < replaced.Start {
        result.Add(TextStyleRange(TextRange(r.Start, replaced.Start - r.Start), span.Style, span.Key))
      }
      if r.End > end {
        result.Add(TextStyleRange(
          (span.Key ?? "") + suffix, TextRange(replaced.Start + text.Length, r.End - end), span.Style))
      }
    }
  }
  for i in 0 ... inserted.Count {
    let (span, r) = (inserted[i], inserted[i].Range)
    if r.Start < 0 || r.Length < 0 || r.Start > text.Length - r.Length {
      throw ArgumentOutOfRangeException("fragmentRelativeStyles")
    }
    if isSplitSurrogate(text, r.Start) || isSplitSurrogate(text, r.End) {
      throw ArgumentException("Style ranges must end on UTF-16 boundaries", "fragmentRelativeStyles")
    }
    result.Add(TextStyleRange("${suffix}:${i}", TextRange(replaced.Start + r.Start, r.Length), span.Style))
  }
  return result
}
