package Goo

import System
import System.Collections.Generic

/// Specifies the visual side of a text position at a directional boundary.
public enum TextAffinity { Downstream; Upstream }

internal data struct RenderSubFontKey(Family string, Lang string, Size float32, Weight float64,
  Italic bool, Spacing float32, Dir Direction) {
  internal func Matches(in o RenderSubFontKey) bool ->
    Size == o.Size && Weight == o.Weight && Italic == o.Italic && Spacing == o.Spacing
      && Dir == o.Dir && Family == o.Family && Lang == o.Lang

  internal func Matches(n Node) bool ->
    Size == TextLayouts.fontSize(n) && Weight == n.FontWeight
      && Italic == (n.FontStyle == FontStyle.Italic) && Spacing == TextLayouts.letterSpacing(n)
      && Dir == n.Direction && Family == n.FontFamily && Lang == n.Language

  shared {
    internal func From(n Node) RenderSubFontKey -> RenderSubFontKey(n.FontFamily, n.Language,
      TextLayouts.fontSize(n), n.FontWeight, n.FontStyle == FontStyle.Italic,
      TextLayouts.letterSpacing(n), n.Direction)
  }
}

internal data struct TextParagraphAnalysis(Start int32, End int32, Text string,
  Resolution BidiResolution?, FontFamily string, FontSize float32, FontWeight float64,
  Italic bool, LetterSpacing float32, Direction Direction, Language string = "")

internal class TextAnalysis {
  internal var Source string = ""
  internal var Display string = ""
  internal var Transform TextTransform
  internal var Font RenderSubFontKey
  internal var First TextParagraphAnalysis
  internal var Additional []?TextParagraphAnalysis
  internal var ParagraphCount int32
  internal func Paragraph(index int32) TextParagraphAnalysis -> index == 0 ? First : Additional!![index - 1]
}

internal sealed data class PassiveTextRangeBlob(Ranges []TextStyleRange)
internal sealed data class PassiveTextPresentation(Content string,
  Ranges []TextStyleRange, DisplayRanges []TextStyleRange, Signature uint64)
internal data struct PassiveTextPresentationChange(Changed bool, FlowChanged bool)

internal class PassiveTextRangeBlobs {
  shared {
    private let empty []TextStyleRange = []TextStyleRange{}
    internal func Read(text Text) []TextStyleRange ->
      if let v = Values(text) { v.AsSpan().ToArray() } else { empty }
    internal func Values(text Text) []?TextStyleRange -> text.Rare?.PassiveTextRanges?.Ranges

    internal func Write(text Text, ranges IReadOnlyList[TextStyleRange]?) {
      if let value = ranges && value.Count != 0 {
        let copy = [value.Count]TextStyleRange
        for i in 0 ... value.Count { copy[i] = value[i] }
        text.EnsureRare().PassiveTextRanges = PassiveTextRangeBlob(copy)
        text.HasPassiveTextRanges = true
      } else {
        if let rare = text.Rare { rare.PassiveTextRanges = nil }
        text.HasPassiveTextRanges = false
      }
    }
  }
}

internal class PassiveTextPresentations {
  shared {
    internal func Apply(n Node, content string, ranges []?TextStyleRange) PassiveTextPresentationChange {
      if ranges == nil || ranges.Length == 0 {
        guard let prior = n.PassiveTextPresentation else { return PassiveTextPresentationChange{} }
        n.PassiveTextPresentation = nil
        forgetTransforms(n, prior.Ranges)
        return PassiveTextPresentationChange(true, rangesAffectFlow(prior.Ranges))
      }
      if let cur = n.PassiveTextPresentation && cur.Content == content && sameRanges(cur.Ranges, ranges) {
        return PassiveTextPresentationChange{}
      }
      validateRanges(ranges)
      let display = [ranges.Length]TextStyleRange
      for i in 0 ... ranges.Length {
        let r = ranges[i].Range
        let start = Math.Min(r.Start, content.Length)
        display[i] = TextStyleRange(TextRange(start, Math.Min(r.Length, content.Length - start)), ranges[i].Style)
      }
      var flow = rangesAffectFlow(ranges)
      if let prior = n.PassiveTextPresentation {
        flow = flow || rangesAffectFlow(prior.Ranges)
        forgetTransforms(n, prior.Ranges)
      }
      forgetTransforms(n, display)
      n.PassiveTextPresentation = PassiveTextPresentation(content, ranges.AsSpan().ToArray(), display, computeSignature(display))
      return PassiveTextPresentationChange(true, flow)
    }

    /// Returns the content with the transform of the node and of its ranges. A transform keeps the length.
    internal func Transformed(n Node) string {
      var text = TextLayouts.transformText(n.Content, n.TextTransform)
      guard let ranges = Read(n) else { return text }
      for r in ranges {
        if let transform = r.Style.TextTransform {
          text = text.Substring(0, r.Range.Start)
            + TextLayouts.transformText(n.Content.Substring(r.Range.Start, r.Range.Length), transform)
            + text.Substring(r.Range.End)
        }
      }
      return text
    }

    private func forgetTransforms(n Node, ranges []TextStyleRange) {
      for r in ranges { if r.Style.TextTransform != nil { TextAnalyses.Remove(n) } }
    }

    internal func Read(n Node) []?TextStyleRange -> n.PassiveTextPresentation?.DisplayRanges
    internal func Signature(n Node) uint64 -> n.PassiveTextPresentation?.Signature ?? 0uL
    internal func Remove(n Node) { n.PassiveTextPresentation = nil }
    internal func SameDisplayRanges(l []?TextStyleRange, r []?TextStyleRange) bool ->
      l == nil || r == nil ? l == nil && r == nil : Object.ReferenceEquals(l, r) || sameRanges(l, r)

    private func computeSignature(ranges []TextStyleRange) uint64 {
      var (h1, h2) = (HashCode(), HashCode())
      h1.Add(ranges.Length)
      h2.Add(ranges.Length * 17)
      for r in ranges {
        h1.Add(HashCode.Combine(r.Range.Start, r.Range.Length))
        h2.Add(r.Range.Length ^ (r.Range.Start << 5))
        guard let entries = r.Style.Entries() else { continue }
        var cur = entries.Cursor()
        while cur.MoveNext() {
          let e = cur.Current
          h1.Add(HashCode.Combine(int32(e.Field), e.A, e.B))
          h2.Add(HashCode.Combine(e.C, e.D))
          if let t = entryText(e) {
            h1.Add(t, StringComparer.Ordinal)
            h2.Add(t.Length)
          }
          if isRelativeStyleLength(e) {
            let lv = entryLength(e)
            h2.Add(HashCode.Combine(int32(lv.Unit), lv.Value))
          }
          if let sh = entryShadows(e) {
            let cnt = textShadowCount(sh)
            h2.Add(cnt)
            for s in 0 ... cnt {
              let c = textShadowAt(sh, s).Color
              h1.Add(HashCode.Combine(c.R, c.G))
              h2.Add(HashCode.Combine(c.B, c.A))
            }
          }
        }
      }
      let c = (uint64(uint32(h1.ToHashCode())) << 32) | uint64(uint32(h2.ToHashCode()))
      return c == 0uL ? 1uL : c
    }

    private func validateRanges(ranges []TextStyleRange) {
      for v in ranges {
        if v.Range.Start < 0 || v.Range.Length < 0 { throw ArgumentOutOfRangeException("StyleRanges") }
        validateInlineStyle(v.Style, "StyleRanges")
      }
    }

    private func sameRanges(l []TextStyleRange, r []TextStyleRange) bool {
      if l.Length != r.Length { return false }
      for i in 0 ... l.Length {
        if l[i].Range != r[i].Range || !sameStyleEntries(l[i].Style.Entries(), r[i].Style.Entries()) {
          return false
        }
      }
      return true
    }

    private func rangesAffectFlow(ranges []TextStyleRange) bool {
      for r in ranges {
        guard let entries = r.Style.Entries() else { continue }
        var cur = entries.Cursor()
        while cur.MoveNext() {
          let f = cur.Current.Field
          if f == StyleField.Language || f == StyleField.FontFamily || f == StyleField.FontSize
            || f == StyleField.FontWeight || f == StyleField.FontStyle || f == StyleField.LetterSpacing
            || f == StyleField.LineHeight || f == StyleField.Direction
            || f == StyleField.TextTransform { return true }
        }
      }
      return false
    }
  }
}

internal data class TextResolvedStyle {
  internal prop Color Color { get; set; }
  internal prop BackgroundColor Color { get; set; }
  internal prop FontFamily string { get; set; }
  internal prop Language string { get; set; }
  internal prop FontSize float32 { get; set; }
  internal prop FontWeight float64 { get; set; }
  internal prop FontStyle FontStyle { get; set; }
  internal prop LetterSpacing float32 { get; set; }
  internal prop LineHeight float32 { get; set; }
  internal prop Decoration TextDecoration { get; set; }
  internal prop StrokeWidth float32 { get; set; }
  internal prop StrokeColor Color { get; set; }
  internal prop Shadows []?BoxShadow { get; set; }
  internal prop Direction Direction { get; set; }
  internal prop Transform TextTransform { get; set; }
  internal prop TextScaleFactor float32 { get; set; }
  internal func Clone() TextResolvedStyle -> cast[TextResolvedStyle](MemberwiseClone())
}

internal class TextPaintRun {
  internal var Shape ShapedText?
  internal var X float32
  internal var DisplayStart int32
  internal var DisplayLength int32
  internal var Style TextResolvedStyle
  internal var DecorationSegments []?float32
}

internal class TextRichLine(displayStart int32, width float32, ascent float32,
  descent float32, height float32) {
  internal let DisplayStart int32 = displayStart
  internal var Width float32 = width
  internal var Ascent float32 = ascent
  internal var Descent float32 = descent
  internal var Height float32 = height
  internal var PaintTop float32
  internal var PaintBottom float32
  internal var PaintPad float32
  internal let Runs List[TextPaintRun] = List[TextPaintRun]()
}

internal func textPaintPad(strokeWidth float32, shadows []?BoxShadow) float32 {
  var pad = strokeWidth > 0.0F ? strokeWidth * 0.5F + 1.0F : 0.0F
  for i in 0 ... textShadowCount(shadows) {
    let sh = textShadowAt(shadows, i)
    let b = float32(sh.Blur)
    pad = MathF.Max(pad, (b > 0.0F ? b * 2.0F + 2.0F : 0.0F)
      + MathF.Abs(float32(sh.OffsetX)) + MathF.Abs(float32(sh.OffsetY)))
  }
  return pad
}

internal func textDecorationBottom(decoration TextDecoration, ascent float32, descent float32) float32 {
  if decoration == TextDecoration.None { return descent }
  let t = MathF.Max(1.0F, (descent - ascent) * 0.06F)
  return MathF.Max(descent, MathF.Max(t, descent * 0.45F) + t)
}

internal class TextRichLayout { internal let Lines List[TextRichLine] = List[TextRichLine]() }

internal class TextResolvedStyles {
  shared {
    internal func Base(n Node) TextResolvedStyle -> TextResolvedStyle{
      Color: n.Color, BackgroundColor: Color.Transparent, FontFamily: n.FontFamily,
      Language: n.Language, FontSize: TextLayouts.fontSize(n), FontWeight: n.FontWeight,
      FontStyle: n.FontStyle, LetterSpacing: TextLayouts.letterSpacing(n),
      LineHeight: float32(n.LineHeight), Decoration: n.TextDecoration,
      StrokeWidth: n.TextStrokeWidth.PxValue, StrokeColor: n.TextStrokeColor,
      Shadows: n.TextShadows, Direction: n.Direction, Transform: n.TextTransform,
      TextScaleFactor: n.TextScaleFactor }

    internal func Copy(s TextResolvedStyle) TextResolvedStyle -> s.Clone()

    internal func At(n Node, ranges []TextStyleRange, offset int32) TextResolvedStyle {
      let res = Base(n)
      for cur in ranges {
        if offset >= cur.Range.Start && offset < cur.Range.Start + cur.Range.Length { Apply(res, cur.Style, n) }
      }
      return res
    }

    internal func NextBoundary(ranges []TextStyleRange, offset int32, limit int32) int32 {
      var res = limit
      for item in ranges {
        let s = item.Range.Start
        let e = s + item.Range.Length
        if s > offset && s < res { res = s }
        if e > offset && e < res { res = e }
      }
      return res
    }

    internal func AffectsWidth(l TextResolvedStyle, r TextResolvedStyle) bool ->
      l.Language != r.Language || l.FontFamily != r.FontFamily || l.FontSize != r.FontSize
        || l.FontWeight != r.FontWeight || l.FontStyle != r.FontStyle || l.LetterSpacing != r.LetterSpacing
        || l.Direction != r.Direction

    internal func Apply(r TextResolvedStyle, style Style, n Node) {
      let parentFont = r.FontSize
      var relative = false
      guard let entries = style.Entries() else { return }
      var cur = entries.Cursor()
      while cur.MoveNext() {
        let e = cur.Current
        switch e.Field {
          case StyleField.Color { r.Color = Color.FromNormalized(e.A, e.B, e.C, e.D) }
          case StyleField.BackgroundColor { r.BackgroundColor = Color.FromNormalized(e.A, e.B, e.C, e.D) }
          case StyleField.Language { r.Language = entryText(e) ?? r.Language }
          case StyleField.FontFamily { r.FontFamily = entryText(e) ?? r.FontFamily }
          case StyleField.FontSize {
            r.FontSize = isRelativeStyleLength(e) ? inlineLength(e, parentFont, rootFontSize(n)) : e.A * r.TextScaleFactor
          }
          case StyleField.FontWeight { r.FontWeight = float64(e.A) }
          case StyleField.FontStyle { r.FontStyle = FontStyle(int32(e.A)) }
          case StyleField.LetterSpacing {
            r.LetterSpacing = e.A
            relative = relative || isRelativeStyleLength(e)
          }
          case StyleField.LineHeight { r.LineHeight = e.A }
          case StyleField.TextDecoration { r.Decoration = TextDecoration(int32(e.A)) }
          case StyleField.TextStrokeWidth {
            r.StrokeWidth = e.A
            relative = relative || isRelativeStyleLength(e)
          }
          case StyleField.TextStrokeColor { r.StrokeColor = Color.FromNormalized(e.A, e.B, e.C, e.D) }
          case StyleField.TextShadows { r.Shadows = entryShadows(e) }
          case StyleField.Direction { r.Direction = Direction(int32(e.A)) }
          case StyleField.TextTransform { r.Transform = TextTransform(int32(e.A)) }
          case _ { }
        }
      }
      if !relative { return }
      // An em refers to the final font size, which can come after it.
      let rem = rootFontSize(n)
      cur = entries.Cursor()
      while cur.MoveNext() {
        let e = cur.Current
        if e.Field == StyleField.LetterSpacing { r.LetterSpacing = inlineLength(e, r.FontSize, rem) }
        else if e.Field == StyleField.TextStrokeWidth { r.StrokeWidth = inlineLength(e, r.FontSize, rem) }
      }
    }
  }
}

internal class TextLineShaper {
  shared {
    internal func Base(p TextParagraphAnalysis, start int32, end int32) ShapedText ->
      TextShaping.ShapeLine(p.Text, start, end - start, p.FontFamily, p.FontSize, int32(p.FontWeight),
        p.Italic, p.LetterSpacing, int32(p.Direction), p.Resolution, p.Language)

    internal func Styled(p TextParagraphAnalysis, start int32, end int32, style TextResolvedStyle) ShapedText ->
      Styled(p.Text, p.Resolution, p.Direction, start, end, style)

    internal func Styled(text string, resolution BidiResolution?, baseDir Direction,
      start int32, end int32, s TextResolvedStyle) ShapedText ->
      TextShaping.ShapeLine(text, start, end - start, s.FontFamily, s.FontSize, int32(s.FontWeight),
        s.FontStyle == FontStyle.Italic, s.LetterSpacing, int32(s.Direction),
        s.Direction == baseDir ? resolution : TextShaping.ResolveParagraph(text, int32(s.Direction)), s.Language)

    internal func Entry(n Node, text string) ShapedText -> Base(TextParagraphAnalysis(0, text.Length, text,
      TextShaping.ResolveParagraph(text, int32(n.Direction)), n.FontFamily, TextLayouts.fontSize(n),
      n.FontWeight, n.FontStyle == FontStyle.Italic, TextLayouts.letterSpacing(n), n.Direction, n.Language),
      0, text.Length)
  }
}

internal data struct TextFlowCandidate(Fit int32, Preferred int32, Overflowed bool, Stop bool)

internal class TextFlow {
  shared {
    internal func Consider(cursor int32, fit int32, preferred int32, overflowed bool,
      candidate int32, width float32, limit float32, breakable bool) TextFlowCandidate ->
      width > limit && fit != cursor ? TextFlowCandidate(fit, preferred, true, true)
        : TextFlowCandidate(candidate, breakable ? candidate : preferred, overflowed || width > limit, false)

    internal func Resolve(cursor int32, fit int32, preferred int32, overflowed bool) int32 ->
      overflowed && preferred > cursor ? preferred : fit

    internal func Measure(p TextParagraphAnalysis, start int32, end int32, style TextResolvedStyle) float32 {
      using let shape = TextLineShaper.Styled(p, start, end, style)
      return shape.Width
    }

    internal func MeasureBase(p TextParagraphAnalysis, start int32, end int32,
      measurements Dictionary[int64, float32]? = nil) float32 {
      let key = (int64(p.Start + start) << 32) | int64(p.Start + end)
      if measurements?.TryGetValue(key, out var cached) == true { return cached }
      let w = TextShaping.MeasureLineUncached(p.Text, start, end - start, p.FontFamily, p.FontSize,
        int32(p.FontWeight), p.Italic, p.LetterSpacing, int32(p.Direction), p.Language, p.Resolution)
      if measurements != nil && measurements.Count < 512 { measurements.TryAdd(key, w) }
      return w
    }
  }
}

internal class TextAnalyses {
  shared {
    private let newlines []char = []char{ '\n', '\r' }

    internal func For(n Node) TextAnalysis {
      let fk = RenderSubFontKey.From(n)
      if let cur = n.TextAnalysis {
        return cur.Source == n.Content && cur.Transform == n.TextTransform
          && cur.Font.Matches(in fk) ? cur : buildInto(cur, n, fk)
      }
      let next = buildInto(TextAnalysis(), n, fk)
      n.TextAnalysis = next
      return next
    }

    internal func Remove(n Node) { n.TextAnalysis = nil }
    internal func ShapeLine(p TextParagraphAnalysis, start int32, end int32) ShapedText ->
      TextLineShaper.Base(p, start, end)
    internal func ShapeEntry(n Node, text string) ShapedText -> TextLineShaper.Entry(n, text)

    private func buildInto(r TextAnalysis, n Node, fk RenderSubFontKey) TextAnalysis {
      let d = PassiveTextPresentations.Transformed(n)
      r.Source = n.Content
      r.Display = d
      r.Transform = n.TextTransform
      r.Font = fk
      if d.IndexOfAny(newlines) < 0 {
        r.ParagraphCount = 1
        r.Additional = nil
        r.First = makePara(r, 0, d.Length)
        return r
      }
      let list = List[TextParagraphAnalysis]()
      var start int32 = 0
      while start <= d.Length {
        let nl = d.IndexOfAny(newlines, start)
        let end = nl < 0 ? d.Length : nl
        list.Add(makePara(r, start, end))
        if nl < 0 { break }
        start = end + (d[end] == '\r' && end + 1 < d.Length && d[end + 1] == '\n' ? 2 : 1)
      }
      r.ParagraphCount = list.Count
      r.First = list[0]
      let req = list.Count - 1
      if r.Additional == nil || r.Additional!!.Length < req { r.Additional = [req]TextParagraphAnalysis }
      else if r.Additional!!.Length > req { Array.Clear(r.Additional!!, req, r.Additional!!.Length - req) }
      for i in 0 ... req { r.Additional!![i] = list[i + 1] }
      return r
    }

    private func makePara(a TextAnalysis, s int32, e int32) TextParagraphAnalysis {
      let text = a.Display.Substring(s, e - s)
      let f = a.Font
      return TextParagraphAnalysis(s, e, text, TextShaping.ResolveParagraph(text, int32(f.Dir)),
        f.Family, f.Size, f.Weight, f.Italic, f.Spacing, f.Dir, f.Lang)
    }
  }
}

internal class EntryShapeState {
  internal var Content string = ""
  internal var Display string = ""
  internal var SourceStarts []int32 = []int32{}
  internal var Font RenderSubFontKey
  internal var Password bool
  internal var Shape ShapedText?
  internal var Placeholder string = ""
  internal var PlaceholderShape ShapedText?
  internal func Matches(n Node) bool ->
    Content == n.Buffer && Password == n.Password && Font.Matches(n)
}

internal func protectedTextMask(v string) string -> String('•', UnicodeGraphemes.Starts(v).Length)
internal func protectedTextDisplayOffset(v string, s int32, aff TextAffinity) int32 ->
  mappedDisplayOffset(v, UnicodeGraphemes.Starts(v), s, aff)
internal func protectedTextSourceOffset(v string, d int32) int32 ->
  mappedSourceOffset(v, UnicodeGraphemes.Starts(v), d)
internal func entryDisplayOffset(s EntryShapeState, src int32, aff TextAffinity) int32 ->
  s.Password ? mappedDisplayOffset(s.Content, s.SourceStarts, src, aff) : src
internal func entrySourceOffset(s EntryShapeState, disp int32) int32 ->
  s.Password ? mappedSourceOffset(s.Content, s.SourceStarts, disp) : disp

private func mappedDisplayOffset(v string, starts []int32, src int32, aff TextAffinity) int32 {
  if src <= 0 { return 0 }
  if src >= v.Length { return starts.Length }
  for i in 0 ... starts.Length {
    if starts[i] == src { return i }
    if starts[i] > src { return aff == TextAffinity.Upstream ? i - 1 : i }
  }
  return starts.Length
}

private func mappedSourceOffset(v string, starts []int32, d int32) int32 ->
  d <= 0 ? 0 : (d >= starts.Length ? v.Length : starts[d])

internal class TextMetrics {
  shared { internal let Shared TextMetrics = TextMetrics() }
  internal func Spacing(n Node) float32 -> n.LetterSpacing.Unit == LengthUnit.Px ? n.LetterSpacing.Value : 0.0F
  internal func Shape(n Node, text string) ShapedText -> TextAnalyses.ShapeEntry(n, text)

  internal func BufferShape(n Node) ShapedText {
    if let c = n.EntryShape {
      if let s = c.Shape {
        if c.Matches(n) { return s }
        s.Dispose()
      }
      c.PlaceholderShape?.Dispose()
      n.EntryShape = nil
    }
    let starts = n.Password ? UnicodeGraphemes.Starts(n.Buffer) : []int32{}
    let disp = n.Password ? String('•', starts.Length) : n.Buffer
    let shaped = Shape(n, disp)
    n.EntryShape = EntryShapeState{ Content: n.Buffer, Display: disp, SourceStarts: starts,
      Font: RenderSubFontKey.From(n), Password: n.Password, Shape: shaped }
    return shaped
  }

  internal func PlaceholderShape(n Node) ShapedText? {
    if n.Placeholder == "" {
      if let c = n.EntryShape {
        c.PlaceholderShape?.Dispose()
        c.PlaceholderShape = nil
        c.Placeholder = ""
      }
      return nil
    }
    BufferShape(n)
    guard let c = n.EntryShape else { return nil }
    if c.PlaceholderShape == nil || c.Placeholder != n.Placeholder {
      c.PlaceholderShape?.Dispose()
      c.PlaceholderShape = Shape(n, n.Placeholder)
      c.Placeholder = n.Placeholder
    }
    return c.PlaceholderShape
  }

  internal func EntryOffset(n Node, shaped ShapedText) float32 ->
    TextLayouts.lineOffset(n, shaped.Width, shaped.RightToLeft, BoxGeometry.ContentWidth(n))
  internal func EntryOriginX(n Node, shaped ShapedText) float32 ->
    BoxGeometry.ContentLeft(n) + EntryOffset(n, shaped) - n.EditScrollX
  internal func CaretX(n Node, index int32) float32 ->
    BufferShape(n).CaretX(entryDisplayOffset(n.EntryShape!!, index, n.CaretAffinity), int32(n.CaretAffinity))

  private func mapHit(s EntryShapeState, h TextHit) TextHit ->
    TextHit{ Index: entrySourceOffset(s, h.Index), Affinity: h.Affinity }

  private func shape(n Node, out s EntryShapeState) ShapedText {
    let sh = BufferShape(n)
    s = n.EntryShape!!
    return sh
  }

  internal func HitAt(n Node, localX float32, inside bool = false) TextHit {
    let sh = shape(n, out var s)
    return mapHit(s, sh.HitTest(localX - EntryOffset(n, sh) + n.EditScrollX, inside))
  }

  internal func MoveCaret(n Node, delta int32) TextHit {
    let sh = shape(n, out var s)
    return mapHit(s, sh.MoveCaret(entryDisplayOffset(s, n.Caret, n.CaretAffinity), int32(n.CaretAffinity), delta))
  }

  internal func LineEdge(n Node, end bool) TextHit -> mapHit(n.EntryShape!!, BufferShape(n).LineEdge(end))

  internal func Collapse(n Node, delta int32) TextHit {
    let sh = shape(n, out var s)
    return mapHit(s, sh.Collapse(entryDisplayOffset(s, n.Caret, n.CaretAffinity), int32(n.CaretAffinity),
      entryDisplayOffset(s, n.Anchor, n.AnchorAffinity), int32(n.AnchorAffinity), delta))
  }

  internal func SelectionRects(n Node) []float32 {
    let sh = shape(n, out var s)
    return sh.SelectionRects(entryDisplayOffset(s, n.Caret, n.CaretAffinity),
      entryDisplayOffset(s, n.Anchor, n.AnchorAffinity))
  }
}

// Keeps the caret inside the padded view with a 2px margin.
internal func FollowCaret(n Node) {
  let m = TextMetrics.Shared
  let viewW = BoxGeometry.ContentWidth(n)
  if viewW <= 0.0F { return }
  if m.BufferShape(n).Width <= viewW {
    n.EditScrollX = 0.0F
    return
  }
  let cx = m.CaretX(n, n.Caret)
  var sx = n.EditScrollX
  if cx - sx > viewW - 2.0F { sx = cx - viewW + 2.0F }
  if cx - sx < 2.0F { sx = cx - 2.0F }
  n.EditScrollX = MathF.Max(0.0F, sx)
}
