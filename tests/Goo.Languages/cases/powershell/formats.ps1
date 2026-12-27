using namespace System
using namespace System.IO
using namespace System.Text
using namespace Goo

# Text, pictures and drawings that come from other programs.

$fontFile = "$PSScriptRoot/../../../Goo.Tests/Assets/VendSans-VariableFont_wght.ttf"

function ReadRich($richType, $richText) {
    $read = [RichTextCodec]::TryRead($richType, [Encoding]::Latin1.GetBytes($richText))
    if ($null -eq $read) { return 'null' }
    $read.Text.Replace("`n", '|').Replace("`t", '<tab>')
    Describe $read
}

function Describe($described) {
    foreach ($range in $described.Styles) {
        $style = $range.Style
        $set = @($style.FontFamily, $style.FontSize, $style.FontWeight, $style.FontStyle, $style.Color, $style.BackgroundColor, $style.TextDecoration -ne $null)
        "$($range.Range.Start)+$($range.Range.Length):$([string]::Join(',', $set))"
    }
}

function Rtf($rtfBody) { ReadRich 'text/rtf' "{\rtf1\ansi $rtfBody}" }

function Html($htmlBody) { ReadRich 'text/html' $htmlBody }

# The colors at points of a drawing with a size of 100 x 100.
function Drawing($drawingBody) {
    $parsed = [SvgSource]::Parse("<svg viewBox=`"0 0 100 100`" xmlns:xlink=`"http://www.w3.org/1999/xlink`">$drawingBody</svg>")
    Colors { [Svg]@{ Source = $parsed; Width = 100; Height = 100 } } @args
}

function Axis($axisWeight, $axisTag = 'wght') { [FontVariation]::new($axisTag, $axisWeight) }

function FontOf($fontFamily) { [FontSource]::FromPath($fontFamily, $fontFile, 400, $false, 0, [FontVariation[]] $args) }

[ordered]@{
    'rtf-styles' = { Rtf '\b bold\b0  plain \i italic\i0  \ul under\ulnone  \strike gone\strike0  \fs48 large' }
    'rtf-colors-and-fonts' = { Rtf '{\fonttbl{\f0 Arial;}{\f1\fcharset0 Test;}}{\colortbl;\red255\green0\blue0;\red0\green0\blue255;}\f1 a\cf1 b\highlight2 c\cf0\highlight0 d' }
    'rtf-lines-and-signs' = { Rtf 'a\par b\line c\tab d\emdash e\endash f\bullet g\lquote h\rquote i\ldblquote j\rdblquote\~k\_l\{m\}n\\' }
    'rtf-letters-of-other-languages' = { Rtf '\''e9\''fc \u233?\u8364? \uc2\u1078??x \uc0\u26085z' }
    'rtf-code-page' = {
        Rtf '\ansicpg1251 \''cf\''f0'
        Rtf '{\fonttbl{\f0\fcharset204 A;}}\f0 \''cf\''f0'
    }
    'rtf-hidden-parts' = { foreach ($body in '{\*\generator Writer;}{\info{\title T}}a', '{\*\unknown c}b', '{\stylesheet{\s0 N;}}c', '{\pict 0102}d') { Rtf $body } }
    'rtf-groups-keep-their-style' = { Rtf 'a{\b b{\i c}d}e\plain f' }
    'rtf-bad-text' = { foreach ($text in '{\rtf1 a', '{\rtf1 a}b', 'plain', '{\rtf1 \''zz}', '') { ReadRich 'text/rtf' $text } }
    'html-styles' = { Html '<b>bold</b> <i>italic</i> <u>under</u> <s>gone</s> <strong>strong</strong> <em>em</em> <strike>out</strike>' }
    'html-css' = {
        Html ('<span style="color:#ff0000;background-color:rgb(0,0,255);font-size:20px;font-family:''Test'';font-weight:700;font-style:italic;text-decoration:underline line-through">a</span>' +
            '<span style="font-size:12pt;white-space:pre">b  c</span>')
    }
    'html-that-is-not-supported' = { foreach ($body in '<table>x</table>', '<span style="color:nope">x</span>', '<span style="font-size:2em">x</span>', '<span style="margin:0">x</span>') { Html $body } }
    'html-lines' = { Html '<p>one</p><p>two<br>three</p><div>four</div>' }
    'html-letters-and-spaces' = { Html "a  `n b&amp;&lt;&#233;&#x20AC;&nbsp;c<pre>  d`n e</pre>" }
    'html-hidden-parts' = { Html '<!DOCTYPE html><html><head><meta charset="utf-8"><title>t</title></head><body><!-- no -->a<b><i>b</i>c</b></body></html>' }
    'html-bad-text' = { foreach ($body in 'a<b>b', '</i>c', 'a<', 'a&unknown;b', '') { Html $body } }
    'rich-text-goes-around' = {
        $style = [Style]@{ FontFamily = 'Test'; FontSize = 24; FontWeight = 700; FontStyle = 'Italic'; Color = $red; BackgroundColor = $blue; TextDecoration = 'Underline', 'LineThrough' }
        $data = [RichTextCodec]::Write([RichTextFragment]::new("a{b}\é日`nc", [TextStyleRange[]] [TextStyleRange]::new('k', [TextRange]::new(1, 5), $style)))
        foreach ($part in $data.Representations) {
            $read = [RichTextCodec]::TryRead($part.ContentType, $part.Bytes)
            "$($part.ContentType):$($read ? $read.Text.Replace("`n", '|') : ''):$($read ? (Describe $read) -join ';' : '')"
        }
    }
    'svg-basic-shapes' = {
        Drawing @'
<circle cx="20" cy="20" r="10" fill="red"/>
<ellipse cx="60" cy="20" rx="20" ry="5" fill="lime"/>
<polygon points="10,50 30,50 20,70" fill="blue"/>
<polyline points="50 50 90 50 90 90" fill="none" stroke="red" stroke-width="4"/>
<line x1="5" y1="95" x2="60" y2="95" stroke="blue" stroke-width="4"/>
<rect x="40" y="60" width="20" height="20" rx="10" fill="lime"/>
'@ 20 20 60 20 60 28 20 55 70 50 90 70 30 95 50 70 41 61
    }
    'svg-empty-shapes' = {
        Drawing '<polygon points="" fill="red"/><path d=""/><rect width="0" height="9"/><circle r="0"/><rect x="10" y="10" width="10" height="10" fill="blue"/>' 15 15 5 5
    }
    'svg-styles-pass-down' = {
        Drawing @'
<g fill="red" transform="translate(10 0) scale(2)">
<rect width="10" height="10"/>
<rect y="10" width="10" height="10" fill="#00ff00"/>
<rect y="20" width="10" height="10" style="fill:#0000ff"/>
<rect y="30" width="10" height="10" style="fill:black;opacity:.5"/>
</g>
'@ 15 5 15 25 15 45 15 65 5 5
    }
    'svg-hidden-parts' = {
        Drawing @'
<g display="none"><rect width="50" height="50" fill="red"/></g>
<rect x="50" width="50" height="50" fill="red" visibility="hidden"/>
<defs><rect id="r" width="20" height="20" fill="blue"/></defs>
<use href="#r" x="10" y="60"/>
<use xlink:href="#r" x="60" y="60"/>
'@ 10 10 60 10 20 70 70 70
    }
    'svg-symbol' = {
        Drawing @'
<symbol id="s" viewBox="0 0 10 10"><rect width="5" height="10" fill="red"/></symbol>
<use href="#s" x="20" y="20" width="40" height="40"/>
<svg x="70" y="0" width="30" height="30" viewBox="0 0 1 1"><rect width="1" height="1" fill="blue"/></svg>
'@ 30 30 50 30 85 15
    }
    'svg-gradients' = {
        Drawing @'
<defs>
<linearGradient id="a"><stop offset="0" stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient>
<linearGradient id="b" gradientUnits="userSpaceOnUse" x1="0" y1="50" x2="0" y2="100" href="#a"/>
<radialGradient id="c" cx=".5" cy=".5" r=".5"><stop offset="0%" stop-color="lime"/><stop offset="100%" stop-color="black" stop-opacity="0"/></radialGradient>
</defs>
<rect width="100" height="40" fill="url(#a)"/>
<rect y="50" width="40" height="50" fill="url(#b)"/>
<rect x="50" y="50" width="50" height="50" fill="url(#c)"/>
'@ 1 20 50 20 98 20 20 51 20 98 75 75 51 51
    }
    'svg-clips' = {
        Drawing @'
<defs>
<clipPath id="a"><circle cx="25" cy="25" r="20"/></clipPath>
<clipPath id="b" clipPathUnits="objectBoundingBox"><rect width=".5" height="1"/></clipPath>
</defs>
<rect width="50" height="50" fill="red" clip-path="url(#a)"/>
<rect x="50" width="50" height="50" fill="blue" clip-path="url(#b)"/>
'@ 25 25 2 2 60 25 90 25
    }
    'svg-text' = {
        $svg = [SvgSource]::Parse('<svg viewBox="0 0 100 100"><text x="10" y="60" font-family="Test" font-size="60" fill="#ff0000">  H <tspan fill="#0000ff">H</tspan></text></svg>')
        $picture = (Show { Nest ([Container]@{ BackgroundColor = [Color]::White }) ([Svg]@{ Source = $svg; Width = 100; Height = 100 }) } 100 100).Capture()
        $colors = foreach ($x in 0..99) { Pixel $picture $x 50 }
        foreach ($color in 'ff0000', '0000ff') { @($colors -eq $color).Count -gt 5 }
    }
    'svg-strokes' = {
        Drawing @'
<path d="M10 20H90" stroke="red" stroke-width="10" stroke-dasharray="20 10" stroke-dashoffset="5"/>
<path d="M20 50H80" stroke="blue" stroke-width="10" stroke-linecap="square"/>
<path d="M20 70H80" stroke="blue" stroke-width="10" stroke-linecap="round"/>
<path d="M10 90H90" stroke="lime" stroke-width="4" stroke-dasharray="none"/>
'@ 15 20 30 20 40 20 17 47 17 66 50 70 50 90
    }
    'svg-arcs' = {
        Drawing @'
<path d="M10 50A40 40 0 0 1 90 50Z" fill="red"/>
<path d="M10 60A1 1 0 0 0 50 60Z" fill="blue"/>
<path d="M60 60A0 5 0 0 0 90 60L90 90Z" fill="lime"/>
<path d="M5 95A9 9 0 1 1 5 95"/>
'@ 50 20 50 5 30 70 85 70
    }
    'svg-path-commands' = {
        Drawing @'
<path d="m10 10h30v30h-30z" fill="red"/>
<path d="M50 10l30 0 0 30-30 0z" fill="blue"/>
<path d="M10 60c0 40 40 40 40 0s40-40 40 0T90 60" fill="none" stroke="lime" stroke-width="6"/>
<path d="M10,90q20-20,40,0t40,0" fill="none" stroke="red" stroke-width="4"/>
'@ 20 20 60 20 30 90 30 80 70 30 70 100
    }
    'svg-units-and-ratio' = {
        foreach ($size in 'width="50mm" height="1in"', 'width="100%" viewBox="0 0 3 4"', 'width="12pt" height="2em"', 'viewBox="0,0,5,6"', 'width="10" height="20px"') {
            $svg = [SvgSource]::Parse("<svg $size/>")
            (N $svg.ViewBoxWidth $svg.ViewBoxHeight) -join 'x'
        }
    }
    'svg-bad-values' = {
        $bodies = '<path d="M0 0 L"/>', '<rect width="x" height="1"/>', '<rect width="-1" height="1"/>', '<g transform="spin(3)"/>', '<use href="#a" id="a"/>', '<rect fill="nope" width="1" height="1"/>',
            '<unknown/>', '<style/>', '<use href="#none"/>', '<polyline points="5"/>', '<path d="M0 0H1" stroke-dasharray="0 0"/>'
        foreach ($body in $bodies) { Error { [SvgSource]::Parse("<svg viewBox=`"0 0 1 1`">$body</svg>") } }
    }
    'svg-that-moves' = {
        $svg = [SvgSource]::Parse(@'
<svg viewBox="0 0 100 100">
<rect width="20" height="20" fill="#ff0000"><animate attributeName="opacity" values="1;0" dur="1s" repeatCount="indefinite" fill="freeze"/></rect>
<path fill="#0000ff" d="M50 0H70V20H50Z"><animate attributeName="d" values="M50 0H70V20H50Z;M50 50H70V70H50Z" dur="1s" fill="freeze"/></path>
</svg>
'@)
        foreach ($count in 0, 30, 70) {
            $window = Show { Nest ([Container]@{ BackgroundColor = [Color]::White }) ([Svg]@{ Source = $svg; Width = 100; Height = 100 }) } 100 100
            Frames $window $count
            $picture = $window.Capture()
            ((Pixel $picture 10 10) -eq 'ff0000'), (Pixel $picture 60 10), (Pixel $picture 60 60)
        }
    }
    'svg-that-stands-still' = {
        $svg = [SvgSource]::Parse('<svg viewBox="0 0 9 9"><rect width="9" height="9"><animate attributeName="opacity" values="1;0" dur="1s" fill="freeze"/></rect></svg>')
        $window = Show { [Svg]@{ Source = $svg; Width = 9; Playing = $false } }
        Frames $window 3
        $null -eq $window.NextFrameDelay
    }
    'picture-in-print-colors' = {
        $stream = [File]::OpenRead("$PSScriptRoot/../../../Goo.Tests/Assets/local-cmyk.jpg")
        $picture = [ImageSource]::FromStream($stream)
        $stream.Dispose()
        $picture.Width, $picture.Height
    }
    'picture-to-a-bad-path' = { foreach ($path in '', 'missing/folder/a.png') { Error { (Fill $red).SavePng($path) } } }
    'font-with-an-axis' = {
        $thin, $thick = (FontOf 'Thin' (Axis 300)), (FontOf 'Thick' (Axis 800))
        $widths = foreach ($font in $thin, $thick) {
            $font.Register()
            $box = [ElementHandle]::new()
            $null = Show { Nest ([Container]@{ AlignItems = 'Start' }) ([Text]@{ Content = 'wide words'; FontFamily = $font.Family; FontSize = 40; Handle = $box }) }
            $box.BorderBox.Width
        }
        $widths[0] -lt $widths[1]
        Error { FontOf 'a' (Axis 1 'no') }
        Error { FontOf 'a' (Axis ([float]::NaN)) }
        Error { FontOf 'a' (Axis 1) (Axis 2) }
        $thin.Dispose()
        $thick.Dispose()
    }
    'font-that-is-replaced' = {
        $one = FontOf 'Changing' (Axis 300)
        $one.Register()
        $one.Register()
        $box = [ElementHandle]::new()
        $page = [Page]::new({ Nest ([Container]@{ AlignItems = 'Start' }) ([Text]@{ Content = 'wide words'; FontFamily = 'Changing'; FontSize = 40; Handle = $box }) })
        $window = Show $page
        $before = $box.BorderBox.Width
        $two = FontOf 'Changing' (Axis 800)
        Error { $two.Register() }
        $one.Dispose()
        $two.Register()
        $page.Redraw()
        Frames $window 2
        $box.BorderBox.Width -gt $before
        $two.Dispose()
    }
}
