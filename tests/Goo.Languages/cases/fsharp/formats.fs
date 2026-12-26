// Text, pictures and drawings that come from other programs.
module Formats

open System
open System.IO
open System.Text
open Goo
open type Kit

let red, blue = Color.Rgb(255, 0, 0), Color.Rgb(0, 0, 255)
let assets = "../../../Goo.Tests/Assets"
let font = $"{assets}/VendSans-VariableFont_wght.ttf"

let describe (part: TextStyleRange) =
    let style = part.Style
    let values: obj list = [ style.FontFamily; style.FontSize; style.FontWeight; style.FontStyle; style.Color; style.BackgroundColor; style.TextDecoration ]
    let set = values |> List.filter (fun value -> not (isNull value))
    $"{part.Range.Start}+{part.Range.Length}:" + String.Join(",", set)

let read (kind: string) (text: string) =
    match RichTextCodec.TryRead(kind, Encoding.Latin1.GetBytes text) with
    | null -> "null"
    | read -> String.Join(" ", read.Text.Replace("\n", "|").Replace("\t", "<tab>") :: [ for part in read.Styles -> describe part ])

let rtf body = read "text/rtf" (@"{\rtf1\ansi " + body + "}")
let html body = read "text/html" body

// The picture of a drawing with a size of 100 x 100.
let svg points (body: string) =
    let source = """<svg viewBox="0 0 100 100" xmlns:xlink="http://www.w3.org/1999/xlink">""" + body + "</svg>"
    Colors points (fun () -> Svg(SvgSource.Parse source, Width = 100, Height = 100))

// The width of some words in a font.
let wide (family: string) =
    let box = ElementHandle()
    Show(fun () -> Container(Text("wide words", FontFamily = family, FontSize = 40, Handle = box), AlignItems = AlignItems.Start)) |> ignore
    box.BorderBox.Width

let varied family (variations: FontVariation[]) = FontSource.FromPath(family, font, variations = variations)

let cases : (string * (unit -> string)) list = [
    "rtf-styles", fun () -> rtf @"\b bold\b0  plain \i italic\i0  \ul under\ulnone  \strike gone\strike0  \fs48 large"
    "rtf-colors-and-fonts", fun () -> rtf @"{\fonttbl{\f0 Arial;}{\f1\fcharset0 Test;}}{\colortbl;\red255\green0\blue0;\red0\green0\blue255;}\f1 a\cf1 b\highlight2 c\cf0\highlight0 d"
    "rtf-lines-and-signs", fun () -> rtf @"a\par b\line c\tab d\emdash e\endash f\bullet g\lquote h\rquote i\ldblquote j\rdblquote\~k\_l\{m\}n\\"
    "rtf-letters-of-other-languages", fun () -> rtf @"\'e9\'fc \u233?\u8364? \uc2\u1078??x \uc0\u26085z"
    "rtf-code-page", fun () -> Join(rtf @"\ansicpg1251 \'cf\'f0", rtf @"{\fonttbl{\f0\fcharset204 A;}}\f0 \'cf\'f0")
    "rtf-hidden-parts", fun () -> Join(rtf @"{\*\generator Writer;}{\info{\title T}}a", rtf @"{\*\unknown c}b", rtf @"{\stylesheet{\s0 N;}}c", rtf @"{\pict 0102}d")
    "rtf-groups-keep-their-style", fun () -> rtf @"a{\b b{\i c}d}e\plain f"
    "rtf-bad-text", fun () -> String.Join(" ", List.map (read "text/rtf") [ @"{\rtf1 a"; @"{\rtf1 a}b"; "plain"; @"{\rtf1 \'zz}"; "" ])
    "html-styles", fun () -> html "<b>bold</b> <i>italic</i> <u>under</u> <s>gone</s> <strong>strong</strong> <em>em</em> <strike>out</strike>"
    "html-css", fun () ->
        let first = """<span style="color:#ff0000;background-color:rgb(0,0,255);font-size:20px;font-family:'Test';font-weight:700;font-style:italic;text-decoration:underline line-through">a</span>"""
        html (first + """<span style="font-size:12pt;white-space:pre">b  c</span>""")
    "html-that-is-not-supported", fun () ->
        [ "<table>x</table>"; """<span style="color:nope">x</span>"""; """<span style="font-size:2em">x</span>"""; """<span style="margin:0">x</span>""" ]
        |> List.map html
        |> String.concat " "
    "html-lines", fun () -> html "<p>one</p><p>two<br>three</p><div>four</div>"
    "html-letters-and-spaces", fun () -> html "a  \n b&amp;&lt;&#233;&#x20AC;&nbsp;c<pre>  d\n e</pre>"
    "html-hidden-parts", fun () -> html """<!DOCTYPE html><html><head><meta charset="utf-8"><title>t</title></head><body><!-- no -->a<b><i>b</i>c</b></body></html>"""
    "html-bad-text", fun () -> String.Join(" ", List.map html [ "a<b>b"; "</i>c"; "a<"; "a&unknown;b"; "" ])
    "rich-text-goes-around", fun () ->
        let style =
            Style(FontFamily = "Test", FontSize = 24, FontWeight = 700, FontStyle = FontStyle.Italic, Color = red, BackgroundColor = blue, TextDecoration = (TextDecoration.Underline ||| TextDecoration.LineThrough))
        let data = RichTextCodec.Write(RichTextFragment("a{b}\\é日\nc", [| TextStyleRange("k", TextRange(1, 5), style) |]))
        let again (part: TransferRepresentation) =
            match RichTextCodec.TryRead(part.ContentType, part.Bytes) with
            | null -> $"{part.ContentType}::"
            | read ->
                let text, styles = read.Text.Replace("\n", "|"), String.Join(";", Seq.map describe read.Styles)
                $"{part.ContentType}:{text}:{styles}"
        String.Join(" ", Seq.map again data.Representations)
    "svg-basic-shapes", fun () ->
        svg [ 20, 20; 60, 20; 60, 28; 20, 55; 70, 50; 90, 70; 30, 95; 50, 70; 41, 61 ] """
            <circle cx="20" cy="20" r="10" fill="red"/>
            <ellipse cx="60" cy="20" rx="20" ry="5" fill="lime"/>
            <polygon points="10,50 30,50 20,70" fill="blue"/>
            <polyline points="50 50 90 50 90 90" fill="none" stroke="red" stroke-width="4"/>
            <line x1="5" y1="95" x2="60" y2="95" stroke="blue" stroke-width="4"/>
            <rect x="40" y="60" width="20" height="20" rx="10" fill="lime"/>"""
    "svg-empty-shapes", fun () ->
        svg [ 15, 15; 5, 5 ] """
            <polygon points="" fill="red"/>
            <path d=""/>
            <rect width="0" height="9"/>
            <circle r="0"/>
            <rect x="10" y="10" width="10" height="10" fill="blue"/>"""
    "svg-styles-pass-down", fun () ->
        svg [ 15, 5; 15, 25; 15, 45; 15, 65; 5, 5 ] """
            <g fill="red" transform="translate(10 0) scale(2)">
            <rect width="10" height="10"/>
            <rect y="10" width="10" height="10" fill="#00ff00"/>
            <rect y="20" width="10" height="10" style="fill:#0000ff"/>
            <rect y="30" width="10" height="10" style="fill:black;opacity:.5"/></g>"""
    "svg-hidden-parts", fun () ->
        svg [ 10, 10; 60, 10; 20, 70; 70, 70 ] """
            <g display="none"><rect width="50" height="50" fill="red"/></g>
            <rect x="50" width="50" height="50" fill="red" visibility="hidden"/>
            <defs><rect id="r" width="20" height="20" fill="blue"/></defs>
            <use href="#r" x="10" y="60"/>
            <use xlink:href="#r" x="60" y="60"/>"""
    "svg-symbol", fun () ->
        svg [ 30, 30; 50, 30; 85, 15 ] """
            <symbol id="s" viewBox="0 0 10 10"><rect width="5" height="10" fill="red"/></symbol>
            <use href="#s" x="20" y="20" width="40" height="40"/>
            <svg x="70" y="0" width="30" height="30" viewBox="0 0 1 1"><rect width="1" height="1" fill="blue"/></svg>"""
    "svg-gradients", fun () ->
        svg [ 1, 20; 50, 20; 98, 20; 20, 51; 20, 98; 75, 75; 51, 51 ] """
            <defs>
            <linearGradient id="a"><stop offset="0" stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient>
            <linearGradient id="b" gradientUnits="userSpaceOnUse" x1="0" y1="50" x2="0" y2="100" href="#a"/>
            <radialGradient id="c" cx=".5" cy=".5" r=".5"><stop offset="0%" stop-color="lime"/><stop offset="100%" stop-color="black" stop-opacity="0"/></radialGradient></defs>
            <rect width="100" height="40" fill="url(#a)"/>
            <rect y="50" width="40" height="50" fill="url(#b)"/>
            <rect x="50" y="50" width="50" height="50" fill="url(#c)"/>"""
    "svg-clips", fun () ->
        svg [ 25, 25; 2, 2; 60, 25; 90, 25 ] """
            <defs>
            <clipPath id="a"><circle cx="25" cy="25" r="20"/></clipPath>
            <clipPath id="b" clipPathUnits="objectBoundingBox"><rect width=".5" height="1"/></clipPath></defs>
            <rect width="50" height="50" fill="red" clip-path="url(#a)"/>
            <rect x="50" width="50" height="50" fill="blue" clip-path="url(#b)"/>"""
    "svg-text", fun () ->
        let source = SvgSource.Parse """<svg viewBox="0 0 100 100"><text x="10" y="60" font-family="Test" font-size="60" fill="#ff0000">  H <tspan fill="#0000ff">H</tspan></text></svg>"""
        let picture = Show((fun () -> Container(Svg(source, Width = 100, Height = 100), BackgroundColor = Color.White)), 100, 100).Capture()
        let count color = Seq.length (seq { for x in 0..99 do if Pixel(picture, x, 50) = color then x })
        Join(count "ff0000" > 5, count "0000ff" > 5)
    "svg-strokes", fun () ->
        svg [ 15, 20; 30, 20; 40, 20; 17, 47; 17, 66; 50, 70; 50, 90 ] """
            <path d="M10 20H90" stroke="red" stroke-width="10" stroke-dasharray="20 10" stroke-dashoffset="5"/>
            <path d="M20 50H80" stroke="blue" stroke-width="10" stroke-linecap="square"/>
            <path d="M20 70H80" stroke="blue" stroke-width="10" stroke-linecap="round"/>
            <path d="M10 90H90" stroke="lime" stroke-width="4" stroke-dasharray="none"/>"""
    "svg-arcs", fun () ->
        svg [ 50, 20; 50, 5; 30, 70; 85, 70 ] """
            <path d="M10 50A40 40 0 0 1 90 50Z" fill="red"/>
            <path d="M10 60A1 1 0 0 0 50 60Z" fill="blue"/>
            <path d="M60 60A0 5 0 0 0 90 60L90 90Z" fill="lime"/>
            <path d="M5 95A9 9 0 1 1 5 95"/>"""
    "svg-path-commands", fun () ->
        svg [ 20, 20; 60, 20; 30, 90; 30, 80; 70, 30; 70, 100 ] """
            <path d="m10 10h30v30h-30z" fill="red"/>
            <path d="M50 10l30 0 0 30-30 0z" fill="blue"/>
            <path d="M10 60c0 40 40 40 40 0s40-40 40 0T90 60" fill="none" stroke="lime" stroke-width="6"/>
            <path d="M10,90q20-20,40,0t40,0" fill="none" stroke="red" stroke-width="4"/>"""
    "svg-units-and-ratio", fun () ->
        let size attributes =
            let source = SvgSource.Parse $"<svg {attributes}/>"
            $"{N source.ViewBoxWidth}x{N source.ViewBoxHeight}"
        [ """width="50mm" height="1in" """; """width="100%" viewBox="0 0 3 4" """; """width="12pt" height="2em" """; """viewBox="0,0,5,6" """; """width="10" height="20px" """ ]
        |> List.map size
        |> String.concat " "
    "svg-bad-values", fun () ->
        [ """<path d="M0 0 L"/>"""
          """<rect width="x" height="1"/>"""
          """<rect width="-1" height="1"/>"""
          """<g transform="spin(3)"/>"""
          """<use href="#a" id="a"/>"""
          """<rect fill="nope" width="1" height="1"/>"""
          "<unknown/>"
          "<style/>"
          """<use href="#none"/>"""
          """<polyline points="5"/>"""
          """<path d="M0 0H1" stroke-dasharray="0 0"/>""" ]
        |> List.map (fun body -> Error(fun () -> SvgSource.Parse($"<svg viewBox='0 0 1 1'>{body}</svg>")))
        |> String.concat " "
    "svg-that-moves", fun () ->
        let source =
            SvgSource.Parse """<svg viewBox="0 0 100 100">
                <rect width="20" height="20" fill="#ff0000"><animate attributeName="opacity" values="1;0" dur="1s" repeatCount="indefinite" fill="freeze"/></rect>
                <path fill="#0000ff" d="M50 0H70V20H50Z"><animate attributeName="d" values="M50 0H70V20H50Z;M50 50H70V70H50Z" dur="1s" fill="freeze"/></path></svg>"""
        let at frames =
            let host = Show((fun () -> Container(Svg(source, Width = 100, Height = 100), BackgroundColor = Color.White)), 100, 100)
            Frames(host, frames)
            let picture = host.Capture()
            Join((Pixel(picture, 10, 10) = "ff0000"), Pixel(picture, 60, 10), Pixel(picture, 60, 60))
        Join(at 0, at 30, at 70)
    "svg-that-stands-still", fun () ->
        let source = SvgSource.Parse """<svg viewBox="0 0 9 9"><rect width="9" height="9"><animate attributeName="opacity" values="1;0" dur="1s" fill="freeze"/></rect></svg>"""
        let host = Show(fun () -> Svg(source, Width = 9, Playing = false))
        Frames(host, 3)
        Join(not host.NextFrameDelay.HasValue)
    "picture-in-print-colors", fun () ->
        use stream = File.OpenRead $"{assets}/local-cmyk.jpg"
        let picture = ImageSource.FromStream stream
        Join(picture.Width, picture.Height)
    "picture-to-a-bad-path", fun () -> Join(Error(fun () -> Fill(red).SavePng ""), Error(fun () -> Fill(red).SavePng "missing/folder/a.png"))
    "font-with-an-axis", fun () ->
        use thin = varied "Thin" [| FontVariation("wght", 300f) |]
        use thick = varied "Thick" [| FontVariation("wght", 800f) |]
        thin.Register()
        thick.Register()
        Join(wide "Thin" < wide "Thick", Error(fun () -> varied "a" [| FontVariation("no", 1f) |]), Error(fun () -> varied "a" [| FontVariation("wght", nanf) |]),
            Error(fun () -> varied "a" [| FontVariation("wght", 1f); FontVariation("wght", 2f) |]))
    "font-that-is-replaced", fun () ->
        let one = varied "Changing" [| FontVariation("wght", 300f) |]
        one.Register()
        one.Register()
        let box = ElementHandle()
        let page = Page(fun () -> Container(Text("wide words", FontFamily = "Changing", FontSize = 40, Handle = box), AlignItems = AlignItems.Start))
        let host = ShowCell page
        let before = box.BorderBox.Width
        use two = varied "Changing" [| FontVariation("wght", 800f) |]
        let both = Error(fun () -> two.Register())
        one.Dispose()
        two.Register()
        page.Redraw()
        Frames(host, 2)
        Join(both, box.BorderBox.Width > before)
]
