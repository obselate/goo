using System.Text;
using Goo;
using static Kit;

// Text, pictures and drawings that come from other programs.
static class Formats
{
    private static readonly Color Red = Color.Rgb(255, 0, 0), Green = Color.Rgb(0, 255, 0), Blue = Color.Rgb(0, 0, 255);

    private static string Read(string type, string text)
    {
        var read = RichTextCodec.TryRead(type, Encoding.Latin1.GetBytes(text));
        return read is null ? "null" : Join([read.Text.Replace("\n", "|").Replace("\t", "<tab>"), .. read.Styles.Select(Describe)]);
    }

    private static string Describe(TextStyleRange r) => $"{r.Range.Start}+{r.Range.Length}:" + string.Join(",", new object?[]
    {
        r.Style.FontFamily, r.Style.FontSize, r.Style.FontWeight, r.Style.FontStyle, r.Style.Color, r.Style.BackgroundColor, r.Style.TextDecoration
    }.Where(value => value is not null));

    private static string Rtf(string body) => Read("text/rtf", $"{{\\rtf1\\ansi {body}}}");
    private static string Html(string body) => Read("text/html", body);

    // The picture of a drawing with a size of 100 x 100.
    private static string Svg(string body, params int[] points) =>
        Colors(() => new Svg(SvgSource.Parse($"<svg viewBox=\"0 0 100 100\" xmlns:xlink=\"http://www.w3.org/1999/xlink\">{body}</svg>")) { Width = 100, Height = 100 }, points);

    public static readonly (string, Func<string>)[] Cases =
    [
        ("rtf-styles", () => Rtf(@"\b bold\b0  plain \i italic\i0  \ul under\ulnone  \strike gone\strike0  \fs48 large")),
        ("rtf-colors-and-fonts", () => Rtf(@"{\fonttbl{\f0 Arial;}{\f1\fcharset0 Test;}}{\colortbl;\red255\green0\blue0;\red0\green0\blue255;}\f1 a\cf1 b\highlight2 c\cf0\highlight0 d")),
        ("rtf-lines-and-signs", () => Rtf(@"a\par b\line c\tab d\emdash e\endash f\bullet g\lquote h\rquote i\ldblquote j\rdblquote\~k\_l\{m\}n\\")),
        ("rtf-letters-of-other-languages", () => Rtf(@"\'e9\'fc \u233?\u8364? \uc2\u1078??x \uc0\u26085z")),
        ("rtf-code-page", () => Join(Rtf(@"\ansicpg1251 \'cf\'f0"), Rtf(@"{\fonttbl{\f0\fcharset204 A;}}\f0 \'cf\'f0"))),
        ("rtf-hidden-parts", () => Join(Rtf(@"{\*\generator Writer;}{\info{\title T}}a"), Rtf(@"{\*\unknown c}b"), Rtf(@"{\stylesheet{\s0 N;}}c"), Rtf(@"{\pict 0102}d"))),
        ("rtf-groups-keep-their-style", () => Rtf(@"a{\b b{\i c}d}e\plain f")),
        ("rtf-bad-text", () => Join(Read("text/rtf", @"{\rtf1 a"), Read("text/rtf", @"{\rtf1 a}b"), Read("text/rtf", "plain"), Read("text/rtf", @"{\rtf1 \'zz}"), Read("text/rtf", ""))),
        ("html-styles", () => Html("<b>bold</b> <i>italic</i> <u>under</u> <s>gone</s> <strong>strong</strong> <em>em</em> <strike>out</strike>")),
        ("html-css", () => Html("<span style=\"color:#ff0000;background-color:rgb(0,0,255);font-size:20px;font-family:'Test';font-weight:700;font-style:italic;text-decoration:underline line-through\">a</span><span style=\"font-size:12pt;white-space:pre\">b  c</span>")),
        ("html-that-is-not-supported", () => Join(new[] { "<table>x</table>", "<span style=\"color:nope\">x</span>", "<span style=\"font-size:2em\">x</span>", "<span style=\"margin:0\">x</span>" }.Select(text => (object)Html(text)).ToArray())),
        ("html-lines", () => Html("<p>one</p><p>two<br>three</p><div>four</div>")),
        ("html-letters-and-spaces", () => Html("a  \n b&amp;&lt;&#233;&#x20AC;&nbsp;c<pre>  d\n e</pre>")),
        ("html-hidden-parts", () => Html("<!DOCTYPE html><html><head><meta charset=\"utf-8\"><title>t</title></head><body><!-- no -->a<b><i>b</i>c</b></body></html>")),
        ("html-bad-text", () => Join(Html("a<b>b"), Html("</i>c"), Html("a<"), Html("a&unknown;b"), Html(""))),
        ("rich-text-goes-around", () =>
        {
            var style = new Style { FontFamily = "Test", FontSize = 24, FontWeight = 700, FontStyle = FontStyle.Italic, Color = Red, BackgroundColor = Blue, TextDecoration = TextDecoration.Underline | TextDecoration.LineThrough };
            var data = RichTextCodec.Write(new RichTextFragment("a{b}\\é日\nc", [new TextStyleRange("k", new TextRange(1, 5), style)]));
            return Join([.. data.Representations.Select(r => { var read = RichTextCodec.TryRead(r.ContentType, r.Bytes); return $"{r.ContentType}:{read?.Text.Replace("\n", "|")}:{(read is null ? "" : string.Join(";", read.Styles.Select(Describe)))}"; })]);
        }),
        ("svg-basic-shapes", () => Svg("<circle cx=\"20\" cy=\"20\" r=\"10\" fill=\"red\"/><ellipse cx=\"60\" cy=\"20\" rx=\"20\" ry=\"5\" fill=\"lime\"/><polygon points=\"10,50 30,50 20,70\" fill=\"blue\"/><polyline points=\"50 50 90 50 90 90\" fill=\"none\" stroke=\"red\" stroke-width=\"4\"/><line x1=\"5\" y1=\"95\" x2=\"60\" y2=\"95\" stroke=\"blue\" stroke-width=\"4\"/><rect x=\"40\" y=\"60\" width=\"20\" height=\"20\" rx=\"10\" fill=\"lime\"/>",
            20, 20, 60, 20, 60, 28, 20, 55, 70, 50, 90, 70, 30, 95, 50, 70, 41, 61)),
        ("svg-empty-shapes", () => Svg("<polygon points=\"\" fill=\"red\"/><path d=\"\"/><rect width=\"0\" height=\"9\"/><circle r=\"0\"/><rect x=\"10\" y=\"10\" width=\"10\" height=\"10\" fill=\"blue\"/>", 15, 15, 5, 5)),
        ("svg-styles-pass-down", () => Svg("<g fill=\"red\" transform=\"translate(10 0) scale(2)\"><rect width=\"10\" height=\"10\"/><rect y=\"10\" width=\"10\" height=\"10\" fill=\"#00ff00\"/><rect y=\"20\" width=\"10\" height=\"10\" style=\"fill:#0000ff\"/><rect y=\"30\" width=\"10\" height=\"10\" style=\"fill:black;opacity:.5\"/></g>", 15, 5, 15, 25, 15, 45, 15, 65, 5, 5)),
        ("svg-hidden-parts", () => Svg("<g display=\"none\"><rect width=\"50\" height=\"50\" fill=\"red\"/></g><rect x=\"50\" width=\"50\" height=\"50\" fill=\"red\" visibility=\"hidden\"/><defs><rect id=\"r\" width=\"20\" height=\"20\" fill=\"blue\"/></defs><use href=\"#r\" x=\"10\" y=\"60\"/><use xlink:href=\"#r\" x=\"60\" y=\"60\"/>", 10, 10, 60, 10, 20, 70, 70, 70)),
        ("svg-symbol", () => Svg("<symbol id=\"s\" viewBox=\"0 0 10 10\"><rect width=\"5\" height=\"10\" fill=\"red\"/></symbol><use href=\"#s\" x=\"20\" y=\"20\" width=\"40\" height=\"40\"/><svg x=\"70\" y=\"0\" width=\"30\" height=\"30\" viewBox=\"0 0 1 1\"><rect width=\"1\" height=\"1\" fill=\"blue\"/></svg>", 30, 30, 50, 30, 85, 15)),
        ("svg-gradients", () => Svg("<defs><linearGradient id=\"a\"><stop offset=\"0\" stop-color=\"red\"/><stop offset=\"1\" stop-color=\"blue\"/></linearGradient><linearGradient id=\"b\" gradientUnits=\"userSpaceOnUse\" x1=\"0\" y1=\"50\" x2=\"0\" y2=\"100\" href=\"#a\"/><radialGradient id=\"c\" cx=\".5\" cy=\".5\" r=\".5\"><stop offset=\"0%\" stop-color=\"lime\"/><stop offset=\"100%\" stop-color=\"black\" stop-opacity=\"0\"/></radialGradient></defs><rect width=\"100\" height=\"40\" fill=\"url(#a)\"/><rect y=\"50\" width=\"40\" height=\"50\" fill=\"url(#b)\"/><rect x=\"50\" y=\"50\" width=\"50\" height=\"50\" fill=\"url(#c)\"/>",
            1, 20, 50, 20, 98, 20, 20, 51, 20, 98, 75, 75, 51, 51)),
        ("svg-clips", () => Svg("<defs><clipPath id=\"a\"><circle cx=\"25\" cy=\"25\" r=\"20\"/></clipPath><clipPath id=\"b\" clipPathUnits=\"objectBoundingBox\"><rect width=\".5\" height=\"1\"/></clipPath></defs><rect width=\"50\" height=\"50\" fill=\"red\" clip-path=\"url(#a)\"/><rect x=\"50\" width=\"50\" height=\"50\" fill=\"blue\" clip-path=\"url(#b)\"/>", 25, 25, 2, 2, 60, 25, 90, 25)),
        ("svg-text", () => { var svg = SvgSource.Parse("<svg viewBox=\"0 0 100 100\"><text x=\"10\" y=\"60\" font-family=\"Test\" font-size=\"60\" fill=\"#ff0000\">  H <tspan fill=\"#0000ff\">H</tspan></text></svg>"); var picture = Show(() => new Container(new Svg(svg) { Width = 100, Height = 100 }) { BackgroundColor = Color.White }, 100, 100).Capture(); int Count(string color) { var count = 0; for (var i = 0; i < 100; i++) if (Pixel(picture, i, 50) == color) count++; return count; } return Join(Count("ff0000") > 5, Count("0000ff") > 5); }),
        ("svg-strokes", () => Svg("<path d=\"M10 20H90\" stroke=\"red\" stroke-width=\"10\" stroke-dasharray=\"20 10\" stroke-dashoffset=\"5\"/><path d=\"M20 50H80\" stroke=\"blue\" stroke-width=\"10\" stroke-linecap=\"square\"/><path d=\"M20 70H80\" stroke=\"blue\" stroke-width=\"10\" stroke-linecap=\"round\"/><path d=\"M10 90H90\" stroke=\"lime\" stroke-width=\"4\" stroke-dasharray=\"none\"/>",
            15, 20, 30, 20, 40, 20, 17, 47, 17, 66, 50, 70, 50, 90)),
        ("svg-arcs", () => Svg("<path d=\"M10 50A40 40 0 0 1 90 50Z\" fill=\"red\"/><path d=\"M10 60A1 1 0 0 0 50 60Z\" fill=\"blue\"/><path d=\"M60 60A0 5 0 0 0 90 60L90 90Z\" fill=\"lime\"/><path d=\"M5 95A9 9 0 1 1 5 95\"/>", 50, 20, 50, 5, 30, 70, 85, 70)),
        ("svg-path-commands", () => Svg("<path d=\"m10 10h30v30h-30z\" fill=\"red\"/><path d=\"M50 10l30 0 0 30-30 0z\" fill=\"blue\"/><path d=\"M10 60c0 40 40 40 40 0s40-40 40 0T90 60\" fill=\"none\" stroke=\"lime\" stroke-width=\"6\"/><path d=\"M10,90q20-20,40,0t40,0\" fill=\"none\" stroke=\"red\" stroke-width=\"4\"/>", 20, 20, 60, 20, 30, 90, 30, 80, 70, 30, 70, 100)),
        ("svg-units-and-ratio", () => Join(new[] { "width=\"50mm\" height=\"1in\"", "width=\"100%\" viewBox=\"0 0 3 4\"", "width=\"12pt\" height=\"2em\"", "viewBox=\"0,0,5,6\"", "width=\"10\" height=\"20px\"" }.Select(text => { var svg = SvgSource.Parse($"<svg {text}/>"); return (object)$"{N(svg.ViewBoxWidth)}x{N(svg.ViewBoxHeight)}"; }).ToArray())),
        ("svg-bad-values", () => Join(new[] { "<path d=\"M0 0 L\"/>", "<rect width=\"x\" height=\"1\"/>", "<rect width=\"-1\" height=\"1\"/>", "<g transform=\"spin(3)\"/>", "<use href=\"#a\" id=\"a\"/>", "<rect fill=\"nope\" width=\"1\" height=\"1\"/>", "<unknown/>", "<style/>", "<use href=\"#none\"/>", "<polyline points=\"5\"/>", "<path d=\"M0 0H1\" stroke-dasharray=\"0 0\"/>" }.Select(text => (object)Error(() => SvgSource.Parse($"<svg viewBox=\"0 0 1 1\">{text}</svg>"))).ToArray())),
        ("svg-that-moves", () =>
        {
            var svg = SvgSource.Parse("<svg viewBox=\"0 0 100 100\"><rect width=\"20\" height=\"20\" fill=\"#ff0000\"><animate attributeName=\"opacity\" values=\"1;0\" dur=\"1s\" repeatCount=\"indefinite\" fill=\"freeze\"/></rect><path fill=\"#0000ff\" d=\"M50 0H70V20H50Z\"><animate attributeName=\"d\" values=\"M50 0H70V20H50Z;M50 50H70V70H50Z\" dur=\"1s\" fill=\"freeze\"/></path></svg>");
            string At(int frames) { var host = Show(() => new Container(new Svg(svg) { Width = 100, Height = 100 }) { BackgroundColor = Color.White }, 100, 100); Frames(host, frames); var picture = host.Capture(); return Join(Pixel(picture, 10, 10) == "ff0000", Pixel(picture, 60, 10), Pixel(picture, 60, 60)); }
            return Join(At(0), At(30), At(70));
        }),
        ("svg-that-stands-still", () => { var svg = SvgSource.Parse("<svg viewBox=\"0 0 9 9\"><rect width=\"9\" height=\"9\"><animate attributeName=\"opacity\" values=\"1;0\" dur=\"1s\" fill=\"freeze\"/></rect></svg>"); var host = Show(() => new Svg(svg) { Width = 9, Playing = false }); Frames(host, 3); return Join(host.NextFrameDelay is null); }),
        ("picture-in-print-colors", () => { using var stream = File.OpenRead("../../../Goo.Tests/Assets/local-cmyk.jpg"); var picture = ImageSource.FromStream(stream); return Join(picture.Width, picture.Height); }),
        ("picture-to-a-bad-path", () => Join(Error(() => Fill(Red).SavePng("")), Error(() => Fill(Red).SavePng("missing/folder/a.png")))),
        ("font-with-an-axis", () =>
        {
            const string path = "../../../Goo.Tests/Assets/VendSans-VariableFont_wght.ttf";
            using var thin = FontSource.FromPath("Thin", path, variations: [new FontVariation("wght", 300)]);
            using var thick = FontSource.FromPath("Thick", path, variations: [new FontVariation("wght", 800)]);
            thin.Register();
            thick.Register();
            double Width(string family) { var box = new ElementHandle(); Show(() => new Container(new Text("wide words") { FontFamily = family, FontSize = 40, Handle = box }) { AlignItems = AlignItems.Start }); return box.BorderBox.Width; }
            return Join(Width("Thin") < Width("Thick"), Error(() => FontSource.FromPath("a", path, variations: [new FontVariation("no", 1)])), Error(() => FontSource.FromPath("a", path, variations: [new FontVariation("wght", float.NaN)])),
                Error(() => FontSource.FromPath("a", path, variations: [new FontVariation("wght", 1), new FontVariation("wght", 2)])));
        }),
        ("font-that-is-replaced", () =>
        {
            const string path = "../../../Goo.Tests/Assets/VendSans-VariableFont_wght.ttf";
            var one = FontSource.FromPath("Changing", path, variations: [new FontVariation("wght", 300)]);
            one.Register();
            one.Register();
            var box = new ElementHandle();
            var page = new Page(() => new Container(new Text("wide words") { FontFamily = "Changing", FontSize = 40, Handle = box }) { AlignItems = AlignItems.Start });
            var host = Show(page);
            var before = box.BorderBox.Width;
            using var two = FontSource.FromPath("Changing", path, variations: [new FontVariation("wght", 800)]);
            var both = Error(() => two.Register());
            one.Dispose();
            two.Register();
            page.Redraw();
            Frames(host, 2);
            return Join(both, box.BorderBox.Width > before);
        }),
    ];
}
