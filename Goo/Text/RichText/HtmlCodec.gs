package Goo

import System
import System.Collections.Generic
import System.Globalization
import System.Net
import System.Text

internal shared class HtmlCodec {
  private data struct Frame(Tag string, Style TextStyleProperties, Preserve bool, Hidden bool) { }
  private let fontSizes []float64 = []float64{10.0, 13.0, 16.0, 18.0, 24.0, 32.0, 48.0}

  internal func Read(html string) RichTextFragment {
    let (output, frames) = (FragmentBuilder(), Stack[Frame]())
    var (cur, pos, paraBreak) = (Frame("", default(TextStyleProperties), false, false), 0, false)
    while pos < html.Length {
      if html[pos] != '<' {
        let stop = html.IndexOf('<', pos)
        let end = stop < 0 ? html.Length : stop
        if !cur.Hidden {
          let v = WebUtility.HtmlDecode(html[pos .. end])
          if paraBreak && v.Length != 0 {
            output.Append("\n", cur.Style)
            paraBreak = false
          }
          output.Append(cur.Preserve ? v : collapse(v, output.Last), cur.Style)
        }
        pos = end
        continue
      }
      if html.AsSpan(pos).StartsWith("<!--", StringComparison.Ordinal) {
        let end = html.IndexOf("-->", pos + 4, StringComparison.Ordinal)
        if end < 0 { throw RichInput.Fmt("Incomplete HTML comment.") }
        pos = end + 3
        continue
      }
      let tagEnd = endTag(html, pos + 1)
      var body = html[(pos + 1) .. tagEnd].Trim()
      pos = tagEnd + 1
      if body.StartsWith("!doctype html", StringComparison.OrdinalIgnoreCase) { continue }
      if body.Length == 0 { throw RichInput.Fmt("Empty HTML tag.") }
      let closing = body[0] == '/'
      if closing { body = body[1 ..].TrimStart() }
      var nameEnd = 0
      while nameEnd < body.Length && char.IsAsciiLetterOrDigit(body[nameEnd]) { nameEnd++ }
      if nameEnd == 0 { throw RichInput.Fmt("Invalid HTML tag name.") }
      let tag = body[.. nameEnd].ToLowerInvariant()
      let block = tag is "p" or "div" or "pre"
      if closing {
        if cur.Tag != tag || frames.Count == 0 { throw RichInput.Fmt("Unbalanced HTML tags.") }
        if block && output.Length != 0 { paraBreak = true }
        cur = frames.Pop()
        continue
      }
      if tag == "br" {
        if !cur.Hidden { output.Append("\n", cur.Style) }
        paraBreak = false
        continue
      }
      if tag == "meta" { continue }
      if tag is not ("html" or "head" or "title" or "body" or "p" or "div" or "pre" or "span"
        or "font" or "b" or "strong" or "i" or "em" or "u" or "s" or "strike") {
        throw RichInput.Unsup("Unsupported HTML tag: " + tag)
      }
      if frames.Count == RichInput.MaxDepth { throw RichLimitException() }
      if block && output.Length != 0 && output.Last != '\n' { paraBreak = true }
      var style = switch tag {
        case "b" or "strong": cur.Style with{FontWeight = 700.0}
        case "i" or "em": cur.Style with{FontStyle = FontStyle.Italic}
        case "u": RichInput.WithDec(cur.Style, TextDecoration.Underline, true)
        case "s" or "strike": RichInput.WithDec(cur.Style, TextDecoration.LineThrough, true)
        default: cur.Style
      }
      var preserve = cur.Preserve || tag == "pre"
      readAttrs(body[nameEnd ..], tag, ref style, ref preserve)
      RichInput.ValidateStyle(style)
      frames.Push(cur)
      cur = Frame(tag, style, preserve, cur.Hidden || (tag is "head" or "title"))
    }
    if frames.Count != 0 { throw RichInput.Fmt("Unbalanced HTML tags.") }
    return output.Build()
  }

  internal func Write(text string, runs IReadOnlyList[RichTextCodec.Run]) string {
    let h = StringBuilder("<pre style=\"white-space:pre-wrap\">")
    for run in runs {
      let s = run.Style
      h.Append("<span style=\"")
      if let f = s.FontFamily {
        h.Append("font-family:'")
          .Append(WebUtility.HtmlEncode(f.Replace("\\", "\\\\").Replace("'", "\\'"))).Append("';")
      }
      if let sz = s.FontSize { h.Append("font-size:").Append(num(sz)).Append("px;") }
      if let w = s.FontWeight { h.Append("font-weight:").Append(num(w)).Append(';') }
      if let sl = s.FontStyle { h.Append(sl == FontStyle.Italic ? "font-style:italic;" : "font-style:normal;") }
      if let c = s.Color { appendHex(h, "color", c) }
      if let bg = s.BackgroundColor { appendHex(h, "background-color", bg) }
      if let d = s.TextDecoration {
        h.Append("text-decoration:")
        if d == TextDecoration.None { h.Append("none") }
        if (d & TextDecoration.Underline) != 0 { h.Append("underline ") }
        if (d & TextDecoration.LineThrough) != 0 { h.Append("line-through") }
        h.Append(';')
      }
      h.Append("\">").Append(WebUtility.HtmlEncode(text.Substring(run.Start, run.Length))).Append("</span>")
    }
    return h.Append("</pre>").ToString()
  }

  private func appendHex(h StringBuilder, name string, c Color) ->
    h.Append(name).Append(":#").Append(c.R.ToString("X2"))
      .Append(c.G.ToString("X2")).Append(c.B.ToString("X2")).Append(';')

  private func num(v float64) string -> v.ToString("R", CultureInfo.InvariantCulture)

  private func endTag(html string, start int32) int32 {
    var quote = '\u0000'
    for pos in start ... html.Length {
      let ch = html[pos]
      if quote != '\u0000' { if ch == quote { quote = '\u0000' } }
      else if ch is '\'' or '"' { quote = ch }
      else if ch == '>' { return pos }
    }
    throw RichInput.Fmt("Incomplete HTML tag.")
  }

  private func readAttrs(src string, tag string, ref style TextStyleProperties, ref preserve bool) {
    var pos = 0
    while true {
      while pos < src.Length && char.IsWhiteSpace(src[pos]) { pos++ }
      if pos == src.Length { return }
      var start = pos
      while pos < src.Length && (char.IsAsciiLetterOrDigit(src[pos]) || src[pos] == '-') { pos++ }
      if pos == start { throw RichInput.Fmt("Invalid HTML attribute name.") }
      let key = src[start .. pos].ToLowerInvariant()
      while pos < src.Length && char.IsWhiteSpace(src[pos]) { pos++ }
      if pos == src.Length || src[pos++] != '=' { throw RichInput.Fmt("HTML attribute has no value.") }
      while pos < src.Length && char.IsWhiteSpace(src[pos]) { pos++ }
      if pos == src.Length { throw RichInput.Fmt("HTML attribute has no value.") }
      let q = src[pos] is '\'' or '"' ? src[pos++] : '\u0000'
      start = pos
      while pos < src.Length && (q != '\u0000' ? src[pos] != q : !char.IsWhiteSpace(src[pos])) { pos++ }
      let val = WebUtility.HtmlDecode(src[start .. pos])
      if q != '\u0000' && pos++ == src.Length { throw RichInput.Fmt("Incomplete HTML attribute.") }
      switch key {
        case "style" { applyCss(val, ref style, ref preserve) }
        case "face" when tag == "font" { style = style with{FontFamily = val} }
        case "color" when tag == "font" { style = style with{Color = parseColor(val)} }
        case "size" when tag == "font" {
          if !int32.TryParse(val, out var sz) || sz < 1 || sz > 7 {
            throw RichInput.Unsup("Unsupported HTML font size.")
          }
          style = style with{FontSize = fontSizes[sz - 1]}
        }
        case "class" when val.Length == 0 { }
        case "id" or "lang" or "dir" { throw RichInput.Unsup("Unsupported HTML identity or language.") }
        default { throw RichInput.Unsup("Unsupported HTML attribute: " + key) }
      }
    }
  }

  private func applyCss(text string, ref style TextStyleProperties, ref preserve bool) {
    for decl in text.Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries) {
      let colon = decl.IndexOf(':')
      if colon < 0 { throw RichInput.Fmt("CSS declaration has no value.") }
      let (name, v) = (decl[.. colon].Trim().ToLowerInvariant(), decl[(colon + 1) ..].Trim())
      switch name {
        case "font-family" {
          if v.Contains(',') { throw RichInput.Unsup("Unsupported font fallback list.") }
          style = style with{FontFamily = v.Trim('\'', '"').Replace("\\'", "'").Replace("\\\\", "\\")}
        }
        case "font-size" {
          style = style with{FontSize = v.EndsWith("px", StringComparison.OrdinalIgnoreCase) ? parseNum(v[.. ^2])
            : v.EndsWith("pt", StringComparison.OrdinalIgnoreCase) ? parseNum(v[.. ^2]) * 96.0 / 72.0
            : throw RichInput.Unsup("Unsupported relative CSS font size.")}
        }
        case "font-weight" {
          style = style with{FontWeight = v == "normal" ? 400.0 : v == "bold" ? 700.0 : parseNum(v)}
        }
        case "font-style" {
          style = style with{FontStyle = v == "normal" ? FontStyle.Normal
            : v == "italic" ? FontStyle.Italic : throw RichInput.Unsup("Unsupported CSS font style.")}
        }
        case "color" { style = style with{Color = parseColor(v)} }
        case "background-color" { style = style with{BackgroundColor = parseColor(v)} }
        case "text-decoration", "text-decoration-line" {
          var d = TextDecoration.None
          for part in v.Split(' ', StringSplitOptions.RemoveEmptyEntries) {
            d |= switch part {
              case "none": TextDecoration.None
              case "underline": TextDecoration.Underline
              case "line-through": TextDecoration.LineThrough
              default: throw RichInput.Unsup("Unsupported CSS decoration.")
            }
          }
          style = style with{TextDecoration = d}
        }
        case "white-space" {
          preserve = v is "pre" or "pre-wrap" ? true
            : v == "normal" ? false : throw RichInput.Unsup("Unsupported CSS whitespace.")
        }
        default { throw RichInput.Unsup("Unsupported CSS declaration: " + name) }
      }
    }
  }

  private func collapse(text string, prev char) string {
    var p = prev
    let o = StringBuilder(text.Length)
    for v in text {
      let n = v is ' ' or '\t' or '\r' or '\n' or '\u000C' ? ' ' : v
      if n != ' ' || p is not (' ' or '\n' or '\u0000') { o.Append(n) }
      p = n
    }
    return o.ToString()
  }

  private func parseNum(v string) float64 ->
    float64.TryParse(v, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var n)
      ? n : throw RichInput.Fmt("Invalid CSS number.")

  private func parseColor(v string) Color ->
    Color.TryParse(v, out var parsed) ? parsed : throw RichInput.Unsup("Unsupported CSS color.")
}
