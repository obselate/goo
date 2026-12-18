package Goo

import System
import System.Collections.Generic
import System.Globalization
import System.Text

internal shared class RtfCodec {
  private let header []uint8 = []uint8{0x7B, 0x5C, 0x72, 0x74, 0x66, 0x31}
  private let csKeys []int32 =
    []int32{128, 129, 130, 134, 136, 161, 162, 163, 177, 178, 186, 204, 222, 238, 255}
  private let csPages []int32 = []int32{
    932, 949, 1361, 936, 950, 1253, 1254, 1258, 1255, 1256, 1257, 1251, 874, 1250, 437,
  }
  private let litKeys []string = []string{
    "par", "line", "tab", "emdash", "endash", "bullet", "lquote", "rquote", "ldblquote", "rdblquote",
  }
  private let litVals []string = []string{
    "\n", "\n", "\t", "\u2014", "\u2013", "\u2022", "\u2018", "\u2019", "\u201c", "\u201d",
  }

  init { Encoding.RegisterProvider(CodePagesEncodingProvider.Instance) }

  private data struct State(
    Style TextStyleProperties, Fallback int32, Skip bool, Dest string,
    Font int32, Charset int32, R int32, G int32, B int32, ColorSet bool
  ) { }

  private class Parser(source string) {
    private let output FragmentBuilder = FragmentBuilder()
    private let stack Stack[State] = Stack[State]()
    private let fonts Dictionary[int32, string] = Dictionary[int32, string]()
    private let fontCharsets Dictionary[int32, int32] = Dictionary[int32, int32]()
    private let colors List[Color?] = List[Color?]()
    private let fontName StringBuilder = StringBuilder()
    private let escaped List[uint8] = List[uint8]()
    private var state State = State(default(TextStyleProperties), 1, false, "", -1, -1, 0, 0, 0, false)
    private var pos int32
    private var fallback int32
    private var codePage int32 = 1252
    private var defaultFont int32 = -1
    private var ignorable bool
    private var closed bool

    internal func Read() RichTextFragment {
      while pos < source.Length {
        let ch = source[pos++]
        if closed {
          if !char.IsWhiteSpace(ch) && ch != '\u0000' { throw RichInput.Fmt("RTF content after root.") }
          continue
        }
        if ch is '{' or '}' {
          flushBytes()
          if ch == '{' {
            if stack.Count == RichInput.MaxDepth { throw RichLimitException() }
            stack.Push(state)
          } else {
            if stack.Count == 0 { throw RichInput.Fmt("Unbalanced RTF groups.") }
            state = stack.Pop()
            closed = stack.Count == 0
          }
          ignorable = false
        } else if stack.Count == 0 { throw RichInput.Fmt("RTF content outside root.") }
        else if ch is '\r' or '\n' { continue }
        else if ch == '\\' { readControl() }
        else if ch >= char(128) { escaped.Add(uint8(ch)) }
        else {
          flushBytes()
          let start = pos - 1
          if state.Dest.Length == 0 {
            while pos < source.Length && (source[pos] is >= ' ' and < char(128))
              && source[pos] is not ('\\' or '{' or '}') { pos++ }
          }
          emit(source[start .. pos])
        }
      }
      if !closed || stack.Count != 0 || fallback != 0 { throw RichInput.Fmt("Incomplete RTF.") }
      return output.Build()
    }

    private func readControl() {
      if pos == source.Length { throw RichInput.Fmt("Incomplete RTF escape.") }
      let ch = source[pos++]
      if ch == '\'' {
        if pos + 2 > source.Length || !uint8.TryParse(source.AsSpan(pos, 2), NumberStyles.HexNumber,
          CultureInfo.InvariantCulture, out var octet) { throw RichInput.Fmt("Invalid RTF byte escape.") }
        escaped.Add(octet)
        pos += 2
        return
      }
      flushBytes()
      if ch == '*' {
        ignorable = true
        return
      }
      if !char.IsAsciiLetter(ch) {
        emit(switch ch {
          case '\\' or '{' or '}': ch.ToString() case '~': "\u00A0" case '_': "\u2011" case '-': "\u00AD"
          default: throw RichInput.Unsup("Unsupported RTF control symbol.")
        })
        return
      }
      let start = pos - 1
      while pos < source.Length && char.IsAsciiLetter(source[pos]) { pos++ }
      let (word, ns) = (source[start .. pos], pos)
      if pos < source.Length && source[pos] == '-' { pos++ }
      while pos < source.Length && char.IsAsciiDigit(source[pos]) { pos++ }
      var num int32?
      if pos != ns {
        if !int32.TryParse(source.AsSpan(ns, pos - ns), NumberStyles.AllowLeadingSign,
          CultureInfo.InvariantCulture, out var parsed) { throw RichInput.Fmt("RTF number out of range.") }
        num = parsed
      }
      if pos < source.Length && source[pos] == ' ' { pos++ }
      if word == "bin" { throw RichInput.Unsup("Unsupported RTF binary content.") }
      if ignorable {
        if word is "generator" or "info" or "xmlnstbl" or "latentstyles" { state = state with{Skip = true} }
        else { throw RichInput.Unsup("Unsupported RTF destination: " + word) }
        ignorable = false
      }
      if !state.Skip { applyControl(word, num) }
    }

    private func applyControl(word string, num int32?) {
      let req = () -> num ?? throw RichInput.Fmt("RTF control requires a number.")
      let setS = (s TextStyleProperties) -> state = state with{Style = s}
      let litIdx = Array.IndexOf(RtfCodec.litKeys, word)
      if word == "uc" {
        let count = req()
        if count < 0 || count > 16 { throw RichInput.Unsup("Unsupported RTF fallback count.") }
        state = state with{Fallback = count}
      } else if word == "u" {
        let u = req()
        if u < int32(int16.MinValue) || u > int32(uint16.MaxValue) || fallback != 0 {
          throw RichInput.Fmt("Invalid RTF Unicode escape.")
        }
        emit(char(uint16(u)).ToString())
        fallback = state.Fallback
      } else if state.Dest == "fonttbl" {
        if word == "f" {
          state = state with{Font = req(), Charset = -1}
          fontName.Clear()
        } else if word == "fcharset" { state = state with{Charset = req()} }
        else if word is not ("fnil" or "froman" or "fswiss" or "fmodern"
          or "fscript" or "fdecor" or "ftech" or "fbidi" or "fprq") {
          throw RichInput.Unsup("Unsupported RTF fonttbl control: " + word)
        }
      } else if state.Dest == "colortbl" {
        let ch = req()
        if ch < 0 || ch > 255 { throw RichInput.Fmt("Invalid RTF color channel.") }
        state = switch word {
          case "red": state with{R = ch, ColorSet = true}
          case "green": state with{G = ch, ColorSet = true}
          case "blue": state with{B = ch, ColorSet = true}
          default: throw RichInput.Unsup("Unsupported RTF colortbl control.")
        }
      } else if litIdx >= 0 { emit(RtfCodec.litVals[litIdx]) }
      else {
        let on = num != 0
        let col = () -> {
          let i = req()
          return i >= 0 && i < colors.Count ? colors[i] : throw RichInput.Fmt("Missing RTF color index.")
        }
        switch word {
          case "rtf" { if num != 1 { throw RichInput.Fmt("RTF version must be 1.") } }
          case "ansi", "deflang", "deflangfe", "pard" { }
          case "ansicpg" {
            codePage = req()
            RtfCodec.encodingFor(codePage)
          }
          case "deff" { defaultFont = req() }
          case "fonttbl", "colortbl" { state = state with{Dest = word} }
          case "info", "generator" { state = state with{Skip = true} }
          case "plain" { state = state with{Style = default(TextStyleProperties), Font = -1, Charset = -1} }
          case "b" { setS(state.Style with{FontWeight = on ? 700.0 : 400.0}) }
          case "i" { setS(state.Style with{FontStyle = on ? FontStyle.Italic : FontStyle.Normal}) }
          case "ul" { setS(RichInput.WithDec(state.Style, TextDecoration.Underline, on)) }
          case "ulnone" { setS(RichInput.WithDec(state.Style, TextDecoration.Underline, false)) }
          case "strike" { setS(RichInput.WithDec(state.Style, TextDecoration.LineThrough, on)) }
          case "fs" { setS(state.Style with{FontSize = float64(req()) * 2.0 / 3.0}) }
          case "f" { selectFont(req()) }
          case "cf" { setS(state.Style with{Color = col()}) }
          case "highlight", "chcbpat", "cb" { setS(state.Style with{BackgroundColor = col()}) }
          default { throw RichInput.Unsup("Unsupported RTF control: " + word) }
        }
      }
      RichInput.ValidateStyle(state.Style)
    }

    private func selectFont(font int32) {
      if !fonts.TryGetValue(font, out var family) { throw RichInput.Fmt("Missing RTF font index.") }
      state = state with{
        Font = font, Charset = fontCharsets.GetValueOrDefault(font, -1),
        Style = state.Style with{FontFamily = family},
      }
    }

    private func flushBytes() {
      if escaped.Count == 0 { return }
      let idx = Array.IndexOf(RtfCodec.csKeys, state.Charset)
      let page = state.Charset is -1 or 0 or 1 ? codePage
        : idx >= 0 ? RtfCodec.csPages[idx] : throw RichInput.Unsup("Unsupported RTF charset.")
      if fallback != 0 {
        let skipped = Math.Min(fallback, escaped.Count)
        escaped.RemoveRange(0, skipped)
        fallback -= skipped
      }
      if escaped.Count != 0 { emit(RtfCodec.encodingFor(page).GetString(escaped.ToArray())) }
      escaped.Clear()
    }

    private func emit(raw string) {
      if state.Skip { return }
      var text = raw
      if fallback != 0 {
        let skipped = Math.Min(fallback, text.Length)
        fallback -= skipped
        if skipped == text.Length { return }
        text = text[skipped ..]
      }
      if state.Dest == "fonttbl" {
        for ch in text {
          if ch != ';' {
            if fontName.Length == 256 { throw RichLimitException() }
            fontName.Append(ch)
            continue
          }
          if state.Font < 0 || fonts.Count == RichInput.MaxStyles {
            throw RichInput.Fmt("Invalid RTF font entry.")
          }
          fonts[state.Font] = fontName.ToString().Trim()
          fontCharsets[state.Font] = state.Charset
          fontName.Clear()
        }
      } else if state.Dest == "colortbl" {
        if text != ";" {
          if !string.IsNullOrWhiteSpace(text) { throw RichInput.Fmt("Invalid RTF color entry.") }
          return
        }
        if colors.Count == RichInput.MaxStyles { throw RichLimitException() }
        colors.Add(state.ColorSet ? Color.Rgb(state.R, state.G, state.B) : default(Color?))
        state = state with{R = 0, G = 0, B = 0, ColorSet = false}
      } else {
        if state.Font < 0 && defaultFont >= 0 { selectFont(defaultFont) }
        output.Append(text, state.Style)
      }
    }
  }

  internal func Read(bytes ReadOnlySpan[uint8]) RichTextFragment {
    if !bytes.StartsWith(ReadOnlySpan[uint8](header)) { throw RichInput.Fmt("Clipboard data is not RTF 1.") }
    return Parser(Encoding.Latin1.GetString(bytes)).Read()
  }

  internal func Write(text string, runs IReadOnlyList[RichTextCodec.Run]) string {
    let (fonts, colors) = (List[string](), List[Color]())
    for run in runs {
      if let f = run.Style.FontFamily && !fonts.Contains(f) { fonts.Add(f) }
      if let fg = run.Style.Color && !colors.Contains(fg) { colors.Add(fg) }
      if let bg = run.Style.BackgroundColor && !colors.Contains(bg) { colors.Add(bg) }
    }
    let o = StringBuilder("{\\rtf1\\ansi\\ansicpg1252\\uc1{\\fonttbl")
    for i in 0 ... fonts.Count {
      o.Append("{\\f").Append(i).Append("\\fnil ")
      escape(o, fonts[i], false)
      o.Append(";}")
    }
    o.Append("}{\\colortbl;")
    for c in colors {
      o.Append("\\red").Append(int32(c.R)).Append("\\green").Append(int32(c.G))
        .Append("\\blue").Append(int32(c.B)).Append(';')
    }
    o.Append('}')
    for run in runs {
      let s = run.Style
      if (s.FontWeight != nil && s.FontWeight != 400.0 && s.FontWeight != 700.0)
        || (s.FontSize != nil && Math.Abs(s.FontSize * 1.5 - Math.Round(s.FontSize * 1.5)) > 0.00001) {
        throw RichInput.Unsup("RTF supports normal or bold weight and half-point font sizes.")
      }
      o.Append("{\\plain")
      if let f = s.FontFamily { o.Append("\\f").Append(fonts.IndexOf(f)) }
      if let sz = s.FontSize { o.Append("\\fs").Append(int32(Math.Round(sz * 1.5))) }
      if let w = s.FontWeight { o.Append(w == 700.0 ? "\\b" : "\\b0") }
      if let sl = s.FontStyle { o.Append(sl == FontStyle.Italic ? "\\i" : "\\i0") }
      if let fg = s.Color { o.Append("\\cf").Append(colors.IndexOf(fg) + 1) }
      if let bg = s.BackgroundColor { o.Append("\\highlight").Append(colors.IndexOf(bg) + 1) }
      if let dec = s.TextDecoration {
        o.Append((dec & TextDecoration.Underline) != 0 ? "\\ul" : "\\ulnone")
        o.Append((dec & TextDecoration.LineThrough) != 0 ? "\\strike" : "\\strike0")
      }
      o.Append(' ')
      escape(o, text.AsSpan(run.Start, run.Length), true)
      o.Append('}')
    }
    return o.Append('}').ToString()
  }

  private func escape(o StringBuilder, text ReadOnlySpan[char], breaks bool) {
    for v in text {
      if v is '\\' or '{' or '}' { o.Append('\\').Append(v) }
      else if breaks && v is '\n' or '\t' { o.Append(v == '\n' ? "\\line " : "\\tab ") }
      else if v < char(32) || v > char(126) || (v == ';' && !breaks) {
        o.Append("\\u").Append(int16(v).ToString(CultureInfo.InvariantCulture)).Append('?')
      } else { o.Append(v) }
    }
  }

  private func encodingFor(codePage int32) Encoding {
    try {
      return Encoding.GetEncoding(codePage, EncoderFallback.ExceptionFallback, DecoderFallback.ExceptionFallback)
    } catch (ArgumentException) { throw RichInput.Unsup("Unavailable RTF code page.") }
  }
}
