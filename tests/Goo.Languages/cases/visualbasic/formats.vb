Imports System.IO
Imports System.Text

' Text, pictures and drawings that come from other programs.
Module Formats
    Private ReadOnly Red As Color = Color.Rgb(255, 0, 0), Blue As Color = Color.Rgb(0, 0, 255)
    Private Const Assets As String = "../../../Goo.Tests/Assets"
    Private Const FontFile As String = Assets & "/VendSans-VariableFont_wght.ttf"

    Private Function Read(type As String, content As String) As String
        Dim result = RichTextCodec.TryRead(type, Encoding.Latin1.GetBytes(content))
        If result Is Nothing Then Return "null"
        Return String.Join(" ", result.Styles.Select(AddressOf Describe).Prepend(result.Text.Replace(vbLf, "|").Replace(vbTab, "<tab>")))
    End Function

    Private Function Describe(r As TextStyleRange) As String
        Dim values = New Object() {r.Style.FontFamily, r.Style.FontSize, r.Style.FontWeight, r.Style.FontStyle, r.Style.Color, r.Style.BackgroundColor, r.Style.TextDecoration}
        Return $"{r.Range.Start}+{r.Range.Length}:{String.Join(",", values.Where(Function(value) value IsNot Nothing))}"
    End Function

    Private Function Rtf(body As String) As String
        Return Read("text/rtf", "{\rtf1\ansi " & body & "}")
    End Function

    Private Function Html(body As String) As String
        Return Read("text/html", body)
    End Function

    ' The colors of a drawing with a size of 100 x 100.
    Private Function Drawing(source As XElement, ParamArray points As Integer()) As String
        Return Colors(Function() New Svg(SvgSource.Parse(source.ToString())) With {.Width = 100, .Height = 100}, points)
    End Function

    Private Function Weight(family As String, axis As String, ParamArray values As Single()) As FontSource
        Return FontSource.FromPath(family, FontFile, variations:=values.Select(Function(value) New FontVariation(axis, value)).ToArray())
    End Function

    Public ReadOnly Cases As (Id As String, Run As Func(Of String))() = {
        ("rtf-styles", Function() Rtf("\b bold\b0  plain \i italic\i0  \ul under\ulnone  \strike gone\strike0  \fs48 large")),
        ("rtf-colors-and-fonts", Function() Rtf("{\fonttbl{\f0 Arial;}{\f1\fcharset0 Test;}}{\colortbl;\red255\green0\blue0;\red0\green0\blue255;}\f1 a\cf1 b\highlight2 c\cf0\highlight0 d")),
        ("rtf-lines-and-signs", Function() Rtf("a\par b\line c\tab d\emdash e\endash f\bullet g\lquote h\rquote i\ldblquote j\rdblquote\~k\_l\{m\}n\\")),
        ("rtf-letters-of-other-languages", Function() Rtf("\'e9\'fc \u233?\u8364? \uc2\u1078??x \uc0\u26085z")),
        ("rtf-code-page", Function() Join(Rtf("\ansicpg1251 \'cf\'f0"), Rtf("{\fonttbl{\f0\fcharset204 A;}}\f0 \'cf\'f0"))),
        ("rtf-hidden-parts", Function() Join(Rtf("{\*\generator Writer;}{\info{\title T}}a"), Rtf("{\*\unknown c}b"), Rtf("{\stylesheet{\s0 N;}}c"), Rtf("{\pict 0102}d"))),
        ("rtf-groups-keep-their-style", Function() Rtf("a{\b b{\i c}d}e\plain f")),
        ("rtf-bad-text", Function() Join(Read("text/rtf", "{\rtf1 a"), Read("text/rtf", "{\rtf1 a}b"), Read("text/rtf", "plain"), Read("text/rtf", "{\rtf1 \'zz}"), Read("text/rtf", ""))),
        ("html-styles", Function() Html("<b>bold</b> <i>italic</i> <u>under</u> <s>gone</s> <strong>strong</strong> <em>em</em> <strike>out</strike>")),
        ("html-css", Function() Html("<span style=""color:#ff0000;background-color:rgb(0,0,255);font-size:20px;font-family:'Test';font-weight:700;font-style:italic;text-decoration:underline line-through"">a</span><span style=""font-size:12pt;white-space:pre"">b  c</span>")),
        ("html-that-is-not-supported", Function() String.Join(" ", {"<table>x</table>", "<span style=""color:nope"">x</span>", "<span style=""font-size:2em"">x</span>", "<span style=""margin:0"">x</span>"}.Select(AddressOf Html))),
        ("html-lines", Function() Html("<p>one</p><p>two<br>three</p><div>four</div>")),
        ("html-letters-and-spaces", Function() Html($"a  {vbLf} b&amp;&lt;&#233;&#x20AC;&nbsp;c<pre>  d{vbLf} e</pre>")),
        ("html-hidden-parts", Function() Html("<!DOCTYPE html><html><head><meta charset=""utf-8""><title>t</title></head><body><!-- no -->a<b><i>b</i>c</b></body></html>")),
        ("html-bad-text", Function() Join(Html("a<b>b"), Html("</i>c"), Html("a<"), Html("a&unknown;b"), Html(""))),
        ("rich-text-goes-around", Function()
            Dim style = New Style With {.FontFamily = "Test", .FontSize = 24, .FontWeight = 700, .FontStyle = FontStyle.Italic, .Color = Red, .BackgroundColor = Blue, .TextDecoration = TextDecoration.Underline Or TextDecoration.LineThrough}
            Dim data = RichTextCodec.Write(New RichTextFragment($"a{{b}}\é日{vbLf}c", {New TextStyleRange("k", New TextRange(1, 5), style)}))
            Return String.Join(" ", data.Representations.Select(
                Function(r)
                    Dim result = RichTextCodec.TryRead(r.ContentType, r.Bytes)
                    Return $"{r.ContentType}:{result?.Text.Replace(vbLf, "|")}:{If(result Is Nothing, "", String.Join(";", result.Styles.Select(AddressOf Describe)))}"
                End Function))
        End Function),
        ("svg-basic-shapes", Function() Drawing(
            <svg viewBox="0 0 100 100">
                <circle cx="20" cy="20" r="10" fill="red"/>
                <ellipse cx="60" cy="20" rx="20" ry="5" fill="lime"/>
                <polygon points="10,50 30,50 20,70" fill="blue"/>
                <polyline points="50 50 90 50 90 90" fill="none" stroke="red" stroke-width="4"/>
                <line x1="5" y1="95" x2="60" y2="95" stroke="blue" stroke-width="4"/>
                <rect x="40" y="60" width="20" height="20" rx="10" fill="lime"/>
            </svg>, 20, 20, 60, 20, 60, 28, 20, 55, 70, 50, 90, 70, 30, 95, 50, 70, 41, 61)),
        ("svg-empty-shapes", Function() Drawing(
            <svg viewBox="0 0 100 100">
                <polygon points="" fill="red"/>
                <path d=""/>
                <rect width="0" height="9"/>
                <circle r="0"/>
                <rect x="10" y="10" width="10" height="10" fill="blue"/>
            </svg>, 15, 15, 5, 5)),
        ("svg-styles-pass-down", Function() Drawing(
            <svg viewBox="0 0 100 100">
                <g fill="red" transform="translate(10 0) scale(2)">
                    <rect width="10" height="10"/>
                    <rect y="10" width="10" height="10" fill="#00ff00"/>
                    <rect y="20" width="10" height="10" style="fill:#0000ff"/>
                    <rect y="30" width="10" height="10" style="fill:black;opacity:.5"/>
                </g>
            </svg>, 15, 5, 15, 25, 15, 45, 15, 65, 5, 5)),
        ("svg-hidden-parts", Function() Drawing(
            <svg viewBox="0 0 100 100" xmlns:xlink="http://www.w3.org/1999/xlink">
                <g display="none"><rect width="50" height="50" fill="red"/></g>
                <rect x="50" width="50" height="50" fill="red" visibility="hidden"/>
                <defs><rect id="r" width="20" height="20" fill="blue"/></defs>
                <use href="#r" x="10" y="60"/>
                <use xlink:href="#r" x="60" y="60"/>
            </svg>, 10, 10, 60, 10, 20, 70, 70, 70)),
        ("svg-symbol", Function() Drawing(
            <svg viewBox="0 0 100 100">
                <symbol id="s" viewBox="0 0 10 10"><rect width="5" height="10" fill="red"/></symbol>
                <use href="#s" x="20" y="20" width="40" height="40"/>
                <svg x="70" y="0" width="30" height="30" viewBox="0 0 1 1"><rect width="1" height="1" fill="blue"/></svg>
            </svg>, 30, 30, 50, 30, 85, 15)),
        ("svg-gradients", Function() Drawing(
            <svg viewBox="0 0 100 100">
                <defs>
                    <linearGradient id="a"><stop offset="0" stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient>
                    <linearGradient id="b" gradientUnits="userSpaceOnUse" x1="0" y1="50" x2="0" y2="100" href="#a"/>
                    <radialGradient id="c" cx=".5" cy=".5" r=".5"><stop offset="0%" stop-color="lime"/><stop offset="100%" stop-color="black" stop-opacity="0"/></radialGradient>
                </defs>
                <rect width="100" height="40" fill="url(#a)"/>
                <rect y="50" width="40" height="50" fill="url(#b)"/>
                <rect x="50" y="50" width="50" height="50" fill="url(#c)"/>
            </svg>, 1, 20, 50, 20, 98, 20, 20, 51, 20, 98, 75, 75, 51, 51)),
        ("svg-clips", Function() Drawing(
            <svg viewBox="0 0 100 100">
                <defs>
                    <clipPath id="a"><circle cx="25" cy="25" r="20"/></clipPath>
                    <clipPath id="b" clipPathUnits="objectBoundingBox"><rect width=".5" height="1"/></clipPath>
                </defs>
                <rect width="50" height="50" fill="red" clip-path="url(#a)"/>
                <rect x="50" width="50" height="50" fill="blue" clip-path="url(#b)"/>
            </svg>, 25, 25, 2, 2, 60, 25, 90, 25)),
        ("svg-text", Function()
            Dim source = SvgSource.Parse("<svg viewBox='0 0 100 100'><text x='10' y='60' font-family='Test' font-size='60' fill='#ff0000'>  H <tspan fill='#0000ff'>H</tspan></text></svg>")
            Dim picture = Show(Function() New Container(New Svg(source) With {.Width = 100, .Height = 100}) With {.BackgroundColor = Color.White}, 100, 100).Capture()
            Dim count = Function(shade As String) Enumerable.Range(0, 100).Count(Function(x) Pixel(picture, x, 50) = shade)
            Return Join(count("ff0000") > 5, count("0000ff") > 5)
        End Function),
        ("svg-strokes", Function() Drawing(
            <svg viewBox="0 0 100 100">
                <path d="M10 20H90" stroke="red" stroke-width="10" stroke-dasharray="20 10" stroke-dashoffset="5"/>
                <path d="M20 50H80" stroke="blue" stroke-width="10" stroke-linecap="square"/>
                <path d="M20 70H80" stroke="blue" stroke-width="10" stroke-linecap="round"/>
                <path d="M10 90H90" stroke="lime" stroke-width="4" stroke-dasharray="none"/>
            </svg>, 15, 20, 30, 20, 40, 20, 17, 47, 17, 66, 50, 70, 50, 90)),
        ("svg-arcs", Function() Drawing(
            <svg viewBox="0 0 100 100">
                <path d="M10 50A40 40 0 0 1 90 50Z" fill="red"/>
                <path d="M10 60A1 1 0 0 0 50 60Z" fill="blue"/>
                <path d="M60 60A0 5 0 0 0 90 60L90 90Z" fill="lime"/>
                <path d="M5 95A9 9 0 1 1 5 95"/>
            </svg>, 50, 20, 50, 5, 30, 70, 85, 70)),
        ("svg-path-commands", Function() Drawing(
            <svg viewBox="0 0 100 100">
                <path d="m10 10h30v30h-30z" fill="red"/>
                <path d="M50 10l30 0 0 30-30 0z" fill="blue"/>
                <path d="M10 60c0 40 40 40 40 0s40-40 40 0T90 60" fill="none" stroke="lime" stroke-width="6"/>
                <path d="M10,90q20-20,40,0t40,0" fill="none" stroke="red" stroke-width="4"/>
            </svg>, 20, 20, 60, 20, 30, 90, 30, 80, 70, 30, 70, 100)),
        ("svg-units-and-ratio", Function() String.Join(" ", {"width='50mm' height='1in'", "width='100%' viewBox='0 0 3 4'", "width='12pt' height='2em'", "viewBox='0,0,5,6'", "width='10' height='20px'"}.Select(
            Function(size)
                Dim source = SvgSource.Parse($"<svg {size}/>")
                Return $"{N(source.ViewBoxWidth)}x{N(source.ViewBoxHeight)}"
            End Function))),
        ("svg-bad-values", Function() String.Join(" ", {
            "<path d='M0 0 L'/>", "<rect width='x' height='1'/>", "<rect width='-1' height='1'/>", "<g transform='spin(3)'/>", "<use href='#a' id='a'/>", "<rect fill='nope' width='1' height='1'/>",
            "<unknown/>", "<style/>", "<use href='#none'/>", "<polyline points='5'/>", "<path d='M0 0H1' stroke-dasharray='0 0'/>"
        }.Select(Function(part) ErrorOf(Sub() SvgSource.Parse($"<svg viewBox='0 0 1 1'>{part}</svg>"))))),
        ("svg-that-moves", Function()
            Dim source = SvgSource.Parse(
                <svg viewBox="0 0 100 100">
                    <rect width="20" height="20" fill="#ff0000"><animate attributeName="opacity" values="1;0" dur="1s" repeatCount="indefinite" fill="freeze"/></rect>
                    <path fill="#0000ff" d="M50 0H70V20H50Z"><animate attributeName="d" values="M50 0H70V20H50Z;M50 50H70V70H50Z" dur="1s" fill="freeze"/></path>
                </svg>.ToString())
            Dim at = Function(count As Integer)
                Dim host = Show(Function() New Container(New Svg(source) With {.Width = 100, .Height = 100}) With {.BackgroundColor = Color.White}, 100, 100)
                Frames(host, count)
                Dim picture = host.Capture()
                Return Join(Pixel(picture, 10, 10) = "ff0000", Pixel(picture, 60, 10), Pixel(picture, 60, 60))
            End Function
            Return Join(at(0), at(30), at(70))
        End Function),
        ("svg-that-stands-still", Function()
            Dim source = SvgSource.Parse(<svg viewBox="0 0 9 9"><rect width="9" height="9"><animate attributeName="opacity" values="1;0" dur="1s" fill="freeze"/></rect></svg>.ToString())
            Dim host = Show(Function() New Svg(source) With {.Width = 9, .Playing = False})
            Frames(host, 3)
            Return Join(host.NextFrameDelay Is Nothing)
        End Function),
        ("picture-in-print-colors", Function()
            Using stream = File.OpenRead($"{Assets}/local-cmyk.jpg")
                Dim picture = ImageSource.FromStream(stream)
                Return Join(picture.Width, picture.Height)
            End Using
        End Function),
        ("picture-to-a-bad-path", Function() Join(ErrorOf(Sub() Fill(Red).SavePng("")), ErrorOf(Sub() Fill(Red).SavePng("missing/folder/a.png")))),
        ("font-with-an-axis", Function()
            Using thin = Weight("Thin", "wght", 300), thick = Weight("Thick", "wght", 800)
                thin.Register()
                thick.Register()
                Dim width = Function(family As String)
                    Dim box = New ElementHandle()
                    Show(Function() New Container(New Text("wide words") With {.FontFamily = family, .FontSize = 40, .Handle = box}) With {.AlignItems = AlignItems.Start})
                    Return box.BorderBox.Width
                End Function
                Return Join(width("Thin") < width("Thick"), ErrorOf(Function() Weight("a", "no", 1)), ErrorOf(Function() Weight("a", "wght", Single.NaN)), ErrorOf(Function() Weight("a", "wght", 1, 2)))
            End Using
        End Function),
        ("font-that-is-replaced", Function()
            Dim one = Weight("Changing", "wght", 300)
            one.Register()
            one.Register()
            Dim box = New ElementHandle()
            Dim page = New Page(Function() New Container(New Text("wide words") With {.FontFamily = "Changing", .FontSize = 40, .Handle = box}) With {.AlignItems = AlignItems.Start})
            Dim host = Show(page)
            Dim before = box.BorderBox.Width
            Using two = Weight("Changing", "wght", 800)
                Dim both = ErrorOf(Sub() two.Register())
                one.Dispose()
                two.Register()
                page.Redraw()
                Frames(host, 2)
                Return Join(both, box.BorderBox.Width > before)
            End Using
        End Function)
    }
End Module
