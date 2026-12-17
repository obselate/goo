using System.Diagnostics;
using System.Reflection;
using System.Text;
using Goo;
using Goo.Wasm;
using Goo.Widgets;
using Starling.Css.FontFace;
using Starling.Css.FontLoading;
using Starling.Dom;
using Starling.Html;
using Starling.Js.Bytecode;
using Starling.Js.Parse;
using Starling.Js.Runtime;
using Starling.Layout.Box;
using Starling.Paint;
using Starling.Url;
using LayoutRect = Starling.Layout.Rect;
using StarlingLayoutSize = Starling.Layout.Size;
using GooText = Goo.Text;
using DomElement = Starling.Dom.Element;
using DomText = Starling.Dom.Text;
using StarlingPainter = Starling.Paint.Painter;

var fontBytes = LoadEmbeddedFont();
FontSource.FromMemory("sans-serif", fontBytes).Register();

if (OperatingSystem.IsBrowser())
{
    BrowserWindowHost.Configure();
}

Application.Run(new Window
{
    Title = "Starling-ception",
    Size = new LayoutSize(1080, 720),
    Root = new StarlingCeptionApp(fontBytes)
});

static byte[] LoadEmbeddedFont()
{
    using var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("StarlingCeption.Font.ttf")
        ?? throw new InvalidOperationException("Missing embedded font resource.");
    var bytes = new byte[stream.Length];
    stream.ReadExactly(bytes);
    return bytes;
}

internal sealed class StarlingCeptionApp : Cell
{
    private const int PreviewWidth = 440;
    private const int PreviewHeight = 250;

    private static readonly (string Name, string Url, string Js, string Html)[] Presets =
    [
        (
            "Flex Cards",
            "https://starlingbrowser.com/internals?layer=wasm&host=starling#flex",
            "const layers = ['Starling', 'Goo.Wasm', 'Starling.Js']; layers.map((n, i) => `${i + 1}:${n}`).join(' -> ')",
            """
            <!doctype html>
            <html><head><style>
              body { margin: 0; padding: 14px; background: #0f172a; color: #f8fafc; font-family: sans-serif; }
              .hdr { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
              .pill { background: #2563eb; color: #fff; padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; }
              .row { display: flex; gap: 10px; }
              .card { flex: 1; background: #1e293b; border: 1px solid #334155; border-radius: 10px; padding: 10px; }
              .card h3 { margin: 0 0 6px; font-size: 13px; color: #38bdf8; }
              .card p { margin: 0; font-size: 11px; color: #cbd5e1; line-height: 1.4; }
              .bar { margin-top: 12px; height: 14px; border-radius: 7px; background: linear-gradient(90deg, #38bdf8, #818cf8, #f472b6); }
            </style></head><body>
              <div class="hdr"><strong>Starling Paint Inside Goo.Wasm</strong><span class="pill">LIVE WASM</span></div>
              <div class="row">
                <div class="card"><h3>HTML + DOM</h3><p>HtmlParser builds the live tree directly in WebAssembly.</p></div>
                <div class="card"><h3>CSS + Layout</h3><p>Block &amp; flex boxes resolve frames on-screen.</p></div>
              </div>
              <div class="bar"></div>
            </body></html>
            """
        ),
        (
            "CSS Grid & Badges",
            "https://starlingbrowser.com/pipeline/grid?cascade=1&paint=cpu#boxes",
            "let sum = 0; for (let i = 1; i <= 6; i++) sum += i * i; `sum(1..6^2) = ${sum}`",
            """
            <!doctype html>
            <html><head><style>
              body { margin: 0; padding: 14px; background: #18181b; color: #fafafa; font-family: sans-serif; }
              h2 { margin: 0 0 10px; font-size: 15px; color: #fbbf24; }
              .grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; }
              .tile { background: #27272a; border-left: 4px solid #f59e0b; border-radius: 6px; padding: 8px; }
              .tile.b { border-left-color: #10b981; }
              .tile.c { border-left-color: #ec4899; }
              .k { font-size: 10px; color: #a1a1aa; text-transform: uppercase; }
              .v { font-size: 14px; font-weight: 700; margin-top: 4px; }
            </style></head><body>
              <h2>Starling CSS Grid Pipeline</h2>
              <div class="grid">
                <div class="tile"><div class="k">Stage 1</div><div class="v">Parse</div></div>
                <div class="tile b"><div class="k">Stage 2</div><div class="v">Layout</div></div>
                <div class="tile c"><div class="k">Stage 3</div><div class="v">Paint</div></div>
              </div>
            </body></html>
            """
        ),
        (
            "Typography & Table",
            "https://starlingbrowser.com/engine/spec?mode=table&vm=bytecode#table",
            "({ engine: 'Starling.Js', ecma: 2025, nested: true }).engine + ' OK'",
            """
            <!doctype html>
            <html><head><style>
              body { margin: 0; padding: 14px; background: #0c1917; color: #ecfdf5; font-family: sans-serif; }
              h2 { margin: 0 0 10px; font-size: 15px; color: #34d399; }
              table { width: 100%; border-collapse: collapse; font-size: 11px; }
              th, td { border: 1px solid #1f4b44; padding: 6px 8px; text-align: left; }
              th { background: #134e4a; color: #a7f3d0; }
              td { background: #112a27; }
            </style></head><body>
              <h2>Managed Browser Engine Stages</h2>
              <table>
                <tr><th>Assembly</th><th>Role</th><th>Runtime</th></tr>
                <tr><td>Starling.Html</td><td>WHATWG Parser</td><td>Wasm</td></tr>
                <tr><td>Starling.Layout</td><td>CSS Box Tree</td><td>Wasm</td></tr>
                <tr><td>Starling.Js</td><td>Bytecode VM</td><td>Wasm</td></tr>
              </table>
            </body></html>
            """
        )
    ];

    private readonly StarlingPainter _painter = new();
    private readonly FontFaceRegistry _fonts = new();
    private readonly DynamicImageSource _previewImage = new();

    private int _presetIndex;
    private bool _inspectBoxes;
    private int _activeTab;
    private string _urlInput = Presets[0].Url;
    private string _jsInput = Presets[0].Js;

    private string _domDump = "";
    private string _layoutDump = "";
    private string _jsBytecode = "";
    private string _jsResult = "";
    private string _urlSummary = "";
    private int _domNodeCount;
    private int _layoutBoxCount;
    private double _pipelineMs;

    public StarlingCeptionApp(byte[] fontBytes)
    {
        _fonts.TryAdd(
            new WebFontFace("sans-serif", DeclaredFontFaceTraits.FromDescriptors("400", "", "normal"), UnicodeRange: null, FontDisplay.Auto),
            fontBytes);
        _fonts.TryAdd(
            new WebFontFace("sans-serif", DeclaredFontFaceTraits.FromDescriptors("700", "", "normal"), UnicodeRange: null, FontDisplay.Auto),
            fontBytes);
        RunPipeline();
    }

    private void SelectPreset(int index)
    {
        _presetIndex = index;
        _urlInput = Presets[index].Url;
        _jsInput = Presets[index].Js;
        RunPipeline();
    }

    private void RunPipeline()
    {
        var sw = Stopwatch.StartNew();
        var preset = Presets[_presetIndex];

        // 1. Starling.Html + Starling.Dom
        var document = HtmlParser.Parse(preset.Html);
        var domBuilder = new StringBuilder();
        _domNodeCount = 0;
        DumpDom(document, 0, domBuilder);
        _domDump = domBuilder.ToString().TrimEnd();

        // 2. Starling.Css + Starling.Layout
        var rootBox = _painter.LayoutDocument(
            document,
            new StarlingLayoutSize(PreviewWidth, PreviewHeight),
            images: null,
            webFonts: _fonts);
        var layoutBuilder = new StringBuilder();
        var boxes = new List<LayoutRect>();
        _layoutBoxCount = 0;
        DumpLayout(rootBox, 0, layoutBuilder, boxes);
        _layoutDump = layoutBuilder.ToString().TrimEnd();

        // 3. Starling.Paint (CPU rasterized inside WebAssembly -> Goo ImageSource)
        using (var bitmap = _painter.PaintCpuViewport(
            rootBox,
            new LayoutRect(0, 0, PreviewWidth, PreviewHeight),
            1.0f,
            images: null,
            webFonts: _fonts))
        {
            var rgba = PremultiplyCopy(bitmap.Rgba, bitmap.Width, bitmap.Height, _inspectBoxes ? boxes : null);
            _previewImage.Publish(new Goo.ImageSource(bitmap.Width, bitmap.Height, rgba), takeOwnership: true);
        }

        // 4. Starling.Url (WHATWG URL parser)
        RunUrl();

        // 5. Starling.Js (Parser -> Bytecode Compiler -> Disassembler -> VM)
        RunJs();

        sw.Stop();
        _pipelineMs = sw.Elapsed.TotalMilliseconds;
    }

    private void RunUrl()
    {
        var parsed = WebUrl.TryParse(_urlInput, null);
        if (parsed is null)
        {
            _urlSummary = "Invalid WHATWG URL";
            return;
        }
        _urlSummary = $"scheme={parsed.Protocol}  origin={parsed.Origin}  host={parsed.Host}\npath={parsed.Pathname}  query={parsed.Search}  hash={parsed.Hash}";
    }

    private void RunJs()
    {
        try
        {
            var parser = new JsParser(_jsInput);
            var program = parser.ParseProgram();
            var chunk = JsCompiler.CompileForEval(program, _jsInput);
            _jsBytecode = Disassembler.Disassemble(chunk).TrimEnd();
            var runtime = new JsRuntime();
            JsValue result = default;
            runtime.WithActiveVm(() => { result = runtime.Realm.ActiveVm!.RunEval(chunk); });
            _jsResult = result.ToString();
        }
        catch (Exception ex)
        {
            _jsBytecode = "(compile/runtime error)";
            _jsResult = ex.Message;
        }
    }

    private void DumpDom(Node node, int depth, StringBuilder sb)
    {
        _domNodeCount++;
        if (_domNodeCount > 40) return;
        sb.Append(' ', depth * 2);
        if (node is DomElement el)
        {
            sb.Append('<').Append(el.TagName);
            var cls = el.GetAttribute("class");
            if (!string.IsNullOrEmpty(cls)) sb.Append(" class=\"").Append(cls).Append('"');
            sb.AppendLine(">");
        }
        else if (node is DomText text)
        {
            var trimmed = text.Data.Trim();
            if (trimmed.Length == 0)
            {
                sb.Length -= depth * 2;
                return;
            }
            if (trimmed.Length > 44) trimmed = trimmed[..44] + "...";
            sb.Append('"').Append(trimmed).AppendLine("\"");
            return;
        }
        else
        {
            sb.AppendLine(node.NodeName);
        }

        foreach (var child in node.ChildNodes)
        {
            DumpDom(child, depth + 1, sb);
        }
    }

    private void DumpLayout(Box box, int depth, StringBuilder sb, List<LayoutRect> frames)
    {
        _layoutBoxCount++;
        if (box.Frame.Width > 0 && box.Frame.Height > 0)
        {
            frames.Add(box.Frame);
        }
        if (_layoutBoxCount <= 36)
        {
            sb.Append(' ', depth * 2);
            var tag = box.Element?.TagName ?? box.GetType().Name;
            sb.Append(tag)
              .Append("  (")
              .Append(Math.Round(box.Frame.X)).Append(", ")
              .Append(Math.Round(box.Frame.Y)).Append(")  ")
              .Append(Math.Round(box.Frame.Width)).Append('x')
              .AppendLine(Math.Round(box.Frame.Height).ToString());
        }
        foreach (var child in box.Children)
        {
            DumpLayout(child, depth + 1, sb, frames);
        }
    }

    private static byte[] PremultiplyCopy(byte[] src, int width, int height, List<LayoutRect>? wireframes)
    {
        var dst = new byte[width * height * 4];
        for (int i = 0; i < dst.Length; i += 4)
        {
            byte a = src[i + 3];
            if (a == 255)
            {
                dst[i] = src[i];
                dst[i + 1] = src[i + 1];
                dst[i + 2] = src[i + 2];
                dst[i + 3] = 255;
            }
            else if (a > 0)
            {
                dst[i] = (byte)((src[i] * a + 127) / 255);
                dst[i + 1] = (byte)((src[i + 1] * a + 127) / 255);
                dst[i + 2] = (byte)((src[i + 2] * a + 127) / 255);
                dst[i + 3] = a;
            }
        }

        if (wireframes is not null)
        {
            foreach (var rect in wireframes)
            {
                int x0 = Math.Clamp((int)Math.Round(rect.X), 0, width - 1);
                int y0 = Math.Clamp((int)Math.Round(rect.Y), 0, height - 1);
                int x1 = Math.Clamp((int)Math.Round(rect.X + rect.Width) - 1, 0, width - 1);
                int y1 = Math.Clamp((int)Math.Round(rect.Y + rect.Height) - 1, 0, height - 1);
                for (int x = x0; x <= x1; x++)
                {
                    Plot(dst, width, x, y0, 56, 189, 248);
                    Plot(dst, width, x, y1, 56, 189, 248);
                }
                for (int y = y0; y <= y1; y++)
                {
                    Plot(dst, width, x0, y, 244, 114, 182);
                    Plot(dst, width, x1, y, 244, 114, 182);
                }
            }
        }
        return dst;
    }

    private static void Plot(byte[] buf, int width, int x, int y, byte r, byte g, byte b)
    {
        int idx = (y * width + x) * 4;
        buf[idx] = r;
        buf[idx + 1] = g;
        buf[idx + 2] = b;
        buf[idx + 3] = 255;
    }

    protected override Blob Build() => new Column
    {
        Width = Length.Percent(100),
        Height = Length.Percent(100),
        Padding = 16,
        Gap = 12,
        BackgroundColor = Color.Rgb(13, 19, 31),
        Children =
        [
            BuildHeader(),
            BuildControls(),
            new Row
            {
                Width = Length.Percent(100),
                FlexGrow = 1,
                Gap = 14,
                Children =
                [
                    BuildLeftColumn(),
                    BuildRightColumn()
                ]
            }
        ]
    };

    private Blob BuildHeader() => new Row
    {
        Width = Length.Percent(100),
        Height = 42,
        Gap = 12,
        AlignItems = AlignItems.Center,
        Children =
        [
            new GooText
            {
                Content = "Starling-ception",
                FontSize = 22,
                FontWeight = 700,
                Color = Color.Rgb(241, 245, 249)
            },
            new Badge("Goo.Wasm + Starling 0.7.0", Tone.Info),
            new Badge($"{_domNodeCount} DOM / {_layoutBoxCount} boxes / {_pipelineMs:F1} ms", Tone.Success)
        ]
    };

    private Blob BuildControls() => new Row
    {
        Width = Length.Percent(100),
        Height = 38,
        Gap = 8,
        AlignItems = AlignItems.Center,
        Children =
        [
            PresetButton(0, Presets[0].Name),
            PresetButton(1, Presets[1].Name),
            PresetButton(2, Presets[2].Name),
            new ActionButton(
                _inspectBoxes ? "Boxes: ON" : "Boxes: OFF",
                (Action)(() => { _inspectBoxes = !_inspectBoxes; RunPipeline(); }),
                _inspectBoxes ? ButtonVariant.Primary : ButtonVariant.Default)
        ]
    };

    private Blob PresetButton(int index, string label) => new ActionButton(
        label,
        (Action)(() => SelectPreset(index)),
        _presetIndex == index ? ButtonVariant.Primary : ButtonVariant.Default);

    private Blob BuildLeftColumn() => new Column
    {
        Width = 472,
        Height = Length.Percent(100),
        Gap = 12,
        Children =
        [
            new Column
            {
                Width = Length.Percent(100),
                Padding = 12,
                Gap = 8,
                BorderRadius = 12,
                BorderWidth = 1,
                BorderColor = Color.Rgb(51, 65, 85),
                BackgroundColor = Color.Rgb(20, 28, 44),
                Children =
                [
                    new GooText
                    {
                        Content = "Starling.Paint Live CPU Viewport (Rasterized Inside WebAssembly)",
                        FontSize = 13,
                        FontWeight = 600,
                        Color = Color.Rgb(148, 163, 184)
                    },
                    new Image
                    {
                        Source = _previewImage,
                        Fit = ContentFit.Contain,
                        Width = PreviewWidth,
                        Height = PreviewHeight,
                        BorderRadius = 8,
                        BorderWidth = 1,
                        BorderColor = Color.Rgb(71, 85, 105)
                    }
                ]
            },
            new Column
            {
                Width = Length.Percent(100),
                FlexGrow = 1,
                Padding = 12,
                Gap = 8,
                BorderRadius = 12,
                BorderWidth = 1,
                BorderColor = Color.Rgb(51, 65, 85),
                BackgroundColor = Color.Rgb(20, 28, 44),
                Children =
                [
                    new GooText
                    {
                        Content = "Starling.Url WHATWG Parser",
                        FontSize = 13,
                        FontWeight = 600,
                        Color = Color.Rgb(148, 163, 184)
                    },
                    new TextEntry
                    {
                        Value = _urlInput,
                        Width = Length.Percent(100),
                        Height = 32,
                        Padding = 6,
                        FontSize = 12,
                        Color = Color.White,
                        BackgroundColor = Color.Rgb(30, 41, 59),
                        BorderRadius = 6,
                        BorderWidth = 1,
                        BorderColor = Color.Rgb(71, 85, 105),
                        Cursor = Cursor.Text,
                        OnChange = (Action<string>)(v => { _urlInput = v; RunUrl(); })
                    },
                    new GooText
                    {
                        Content = _urlSummary,
                        FontSize = 12,
                        Color = Color.Rgb(125, 211, 252)
                    }
                ]
            }
        ]
    };

    private Blob BuildRightColumn() => new Column
    {
        FlexGrow = 1,
        Height = Length.Percent(100),
        Gap = 10,
        Children =
        [
            new Row
            {
                Width = Length.Percent(100),
                Height = 34,
                Gap = 8,
                Children =
                [
                    TabButton(0, "DOM Tree"),
                    TabButton(1, "Layout Boxes"),
                    TabButton(2, "JS Bytecode & VM")
                ]
            },
            BuildInspectorPanel()
        ]
    };

    private Blob TabButton(int index, string label) => new ActionButton(
        label,
        (Action)(() => _activeTab = index),
        _activeTab == index ? ButtonVariant.Primary : ButtonVariant.Subtle);

    private Blob BuildInspectorPanel()
    {
        if (_activeTab == 2)
        {
            return new Column
            {
                Width = Length.Percent(100),
                FlexGrow = 1,
                Padding = 12,
                Gap = 8,
                BorderRadius = 12,
                BorderWidth = 1,
                BorderColor = Color.Rgb(51, 65, 85),
                BackgroundColor = Color.Rgb(20, 28, 44),
                Children =
                [
                    new GooText
                    {
                        Content = "Starling.Js Expression (Live Bytecode Disassembly + VM Eval)",
                        FontSize = 13,
                        FontWeight = 600,
                        Color = Color.Rgb(148, 163, 184)
                    },
                    new TextEntry
                    {
                        Value = _jsInput,
                        Width = Length.Percent(100),
                        Height = 32,
                        Padding = 6,
                        FontSize = 12,
                        Color = Color.White,
                        BackgroundColor = Color.Rgb(30, 41, 59),
                        BorderRadius = 6,
                        BorderWidth = 1,
                        BorderColor = Color.Rgb(71, 85, 105),
                        Cursor = Cursor.Text,
                        OnChange = (Action<string>)(v => { _jsInput = v; RunJs(); })
                    },
                    new Row
                    {
                        Width = Length.Percent(100),
                        Padding = 8,
                        BorderRadius = 8,
                        BackgroundColor = Color.Rgb(15, 23, 42),
                        Children =
                        [
                            new GooText
                            {
                                Content = $"VM Result: {_jsResult}",
                                FontSize = 13,
                                FontWeight = 600,
                                Color = Color.Rgb(74, 222, 128)
                            }
                        ]
                    },
                    new Column
                    {
                        Width = Length.Percent(100),
                        FlexGrow = 1,
                        Padding = 10,
                        BorderRadius = 8,
                        Overflow = Overflow.Scroll,
                        Scrollbar = Scrollbar.Always,
                        BackgroundColor = Color.Rgb(15, 23, 42),
                        Children =
                        [
                            new GooText
                            {
                                Content = _jsBytecode,
                                FontSize = 12,
                                Color = Color.Rgb(226, 232, 240)
                            }
                        ]
                    }
                ]
            };
        }

        var heading = _activeTab == 0
            ? $"Starling.Html + Starling.Dom ({_domNodeCount} nodes)"
            : $"Starling.Css + Starling.Layout ({_layoutBoxCount} boxes)";
        var body = _activeTab == 0 ? _domDump : _layoutDump;
        return new Column
        {
            Width = Length.Percent(100),
            FlexGrow = 1,
            Padding = 12,
            Gap = 8,
            BorderRadius = 12,
            BorderWidth = 1,
            BorderColor = Color.Rgb(51, 65, 85),
            BackgroundColor = Color.Rgb(20, 28, 44),
            Children =
            [
                new GooText
                {
                    Content = heading,
                    FontSize = 13,
                    FontWeight = 600,
                    Color = Color.Rgb(148, 163, 184)
                },
                new Column
                {
                    Width = Length.Percent(100),
                    FlexGrow = 1,
                    Padding = 10,
                    BorderRadius = 8,
                    Overflow = Overflow.Scroll,
                    Scrollbar = Scrollbar.Always,
                    BackgroundColor = Color.Rgb(15, 23, 42),
                    Children =
                    [
                        new GooText
                        {
                            Content = body,
                            FontSize = 12,
                            Color = Color.Rgb(226, 232, 240)
                        }
                    ]
                }
            ]
        };
    }
}
