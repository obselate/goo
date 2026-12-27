using Goo;
using Goo.Embedding;
using static Kit;

// Each case opens its page and returns the work to measure.
static class Performance
{
    private static readonly Color Red = Color.Rgb(255, 0, 0), Blue = Color.Rgb(0, 0, 255);

    // Boxes that a page builds again for each step.
    private static Action Rows(int count, Func<int, int, Blob> row)
    {
        var step = 0;
        var page = new Page(() => new Column([.. Enumerable.Range(0, count).Select(i => row(i, step))]));
        var host = Show(page);
        return () =>
        {
            step++;
            page.Redraw();
            host.RenderFrame();
        };
    }

    // An editor that gets one character for each step.
    private static Action Editor(int lines)
    {
        var editor = new TextEditorController(string.Concat(Enumerable.Repeat("a line of text\n", lines)));
        var host = Show(() => new TextEditor(editor) { AutoFocus = true, Width = 400, Height = 300, FontFamily = "Test" });
        host.RenderFrame();
        return () => host.TypeText("a");
    }

    // A page of 200 by 200 units that is drawn again for each step.
    private static Action Draw(Func<int, Blob> build)
    {
        var step = 0;
        var page = new Page(() => new Container(build(step)) { Width = 200, Height = 200, BackgroundColor = Color.White });
        var host = Show(page, 200, 200);
        return () =>
        {
            step++;
            page.Redraw();
            host.Capture();
        };
    }

    private static Action Wrap(int words)
    {
        var text = string.Concat(Enumerable.Repeat("some words ", words / 2));
        var host = Show(() => new Text(text) { FontFamily = "Test" });
        var wide = false;
        return () =>
        {
            wide = !wide;
            host.Resize(wide ? 500 : 400, 300, wide ? 500 : 400, 300);
            host.RenderFrame();
        };
    }

    public static readonly (string, Func<Action>)[] Cases =
    [
        ("idle-frame", () => { var host = Show(() => new Column([.. Enumerable.Range(0, 100).Select(i => new Text($"{i}"))])); return host.RenderFrame; }),
        ("click", () => { var count = 0; var host = Show(() => new Column(new Text($"{count}"), new Button(() => count++) { Width = 50, Height = 50 })); return () => host.Click(AccessibilityRole.Button); }),
        ("open-and-close", () => () => { Show(() => new Column([.. Enumerable.Range(0, 100).Select(i => new Button(new Text($"{i}")))])); CloseAll(); }),
        ("rebuild-the-same-rows", () => Rows(500, (i, _) => new Container { Height = 10, BackgroundColor = Red })),
        ("rebuild-rows-with-a-hover-style", () => { var hover = new Style { BackgroundColor = Blue }; return Rows(500, (i, _) => new Container { Height = 10, BackgroundColor = Red, HoverStyle = hover }); }),
        ("change-a-color", () => Rows(500, (i, step) => new Container { Height = 10, BackgroundColor = step % 2 == 0 ? Red : Blue })),
        ("change-a-color-beside-a-font-size", () => Rows(500, (i, step) => new Container { Height = 10, FontSize = 14, BackgroundColor = step % 2 == 0 ? Red : Blue })),
        ("change-a-text", () => Rows(100, (i, step) => new Text($"{i} {step % 10}") { FontFamily = "Test" })),
        ("change-a-size", () => Rows(500, (i, step) => new Container { Height = step % 2 == 0 ? 10 : 11 })),
        ("move-rows", () => Rows(500, (i, step) => new Container { Key = $"{(i + step) % 500}", Height = 10 })),
        ("add-and-remove-rows", () => Rows(500, (i, step) => new Container { Key = i < 10 ? $"{step}-{i}" : $"{i}", Height = 10 })),
        ("change-one-of-500-cells", () =>
        {
            var states = Enumerable.Range(0, 500).Select(_ => new State<int>(0)).ToArray();
            var host = Show(() => new Column([.. states.Select(state => Cell.Scope(() => new Container { Height = 10, BackgroundColor = state.Value % 2 == 0 ? Red : Blue }))]));
            return () => { states[250].Value++; host.RenderFrame(); };
        }),
        ("scroll-a-list", () =>
        {
            var list = new ElementHandle();
            var host = Show(() => new Virtual(100_000, 20, i => new Text($"{i}") { FontFamily = "Test" }) { Handle = list, Flex = 1 });
            var top = 0;
            return () => { list.JumpTo(y: top = (top + 60) % 1_000_000); host.RenderFrame(); };
        }),
        ("resize-a-grid", () =>
        {
            var host = Show(() => new Container([.. Enumerable.Range(0, 500).Select(_ => new Container { Height = 10 })]) { Flex = 1, Layout = Grid.AutoFill(50) });
            var wide = false;
            return () => { wide = !wide; host.Resize(wide ? 500 : 400, 300, wide ? 500 : 400, 300); host.RenderFrame(); };
        }),
        ("resize-a-flex-page", () =>
        {
            var host = Show(() => new Column([.. Enumerable.Range(0, 100).Select(_ => new Row(new Container { Width = 50 }, new Container { Flex = 1 }, new Container { Flex = 2 }) { Height = 10 })]));
            var wide = false;
            return () => { wide = !wide; host.Resize(wide ? 500 : 400, 300, wide ? 500 : 400, 300); host.RenderFrame(); };
        }),
        ("wrap-a-paragraph", () => Wrap(500)),
        ("wrap-a-long-paragraph", () => Wrap(10_000)),
        ("type-in-a-field", () => { var host = Show(() => new TextEntry { AutoFocus = true, FontFamily = "Test" }); host.RenderFrame(); return () => { host.TypeText("a"); Press(host, Key.Backspace); }; }),
        ("type-in-an-editor", () => Editor(100)),
        ("type-in-a-long-editor", () => Editor(50_000)),
        ("wrap-an-editor-with-colors", () =>
        {
            var editor = new TextEditorController(string.Concat(Enumerable.Repeat("some words ", 200)));
            var layer = new TextPresentationLayer(editor.Document);
            for (var i = 0; i < 50; i++) layer.SetStyle($"{i}", new TextRange(i * 40, 4), new Style { Color = Red });
            var host = Show(() => new TextEditor(editor) { Layers = [layer], TextWrap = TextWrap.Wrap, Flex = 1, FontFamily = "Test" });
            var wide = false;
            return () => { wide = !wide; host.Resize(wide ? 500 : 400, 300, wide ? 500 : 400, 300); host.RenderFrame(); };
        }),
        ("move-the-pointer", () =>
        {
            var hover = new Style { BackgroundColor = Red };
            var host = Show(() => new Column([.. Enumerable.Range(0, 30).Select(_ => new Button { Height = 10, HoverStyle = hover })]));
            var y = 0;
            return () => Move(host, 10, y = (y + 10) % 300);
        }),
        ("animate-a-box", () =>
        {
            Anim<double> turn = null!;
            var page = new Page(() => new Container { Width = 50, Height = 50, Animated = new AnimatedStyle { Rotate = turn } });
            turn = page.Move(0.0);
            var host = Show(page);
            var angle = 0;
            return () => { turn.Snap(angle++ % 360); host.RenderFrame(); };
        }),
        ("change-the-theme", () =>
        {
            Theme light = new() { Button = new Style { BackgroundColor = Red } }, dark = new() { Button = new Style { BackgroundColor = Blue } };
            var host = Show(() => new Column([.. Enumerable.Range(0, 200).Select(_ => new Button { Height = 10 })]));
            var step = 0;
            return () => { host.Window!.Theme = step++ % 2 == 0 ? light : dark; host.RenderFrame(); };
        }),
        ("read-the-page-aloud", () =>
        {
            var step = 0;
            var page = new Page(() => new Column([.. Enumerable.Range(0, 100).Select(i => new Button(new Text($"{i} {step}")))]));
            var host = Show(page);
            return () => { step++; page.Redraw(); host.RenderFrame(); host.Find(AccessibilityRole.Button, $"99 {step}"); };
        }),
        ("draw-boxes", () => Draw(step => new Container([.. Enumerable.Range(0, 50).Select(i => new Container { Width = 100, Height = 4, BorderRadius = 2, BackgroundColor = step % 2 == 0 ? Red : Blue })]))),
        ("draw-text", () => Draw(step => new Text($"{step % 10} some words on a few lines of text that wraps") { FontFamily = "Test", FontSize = 20 })),
        ("draw-circles", () => Draw(step => new Shape((p, _) => { p.Stroke = new Stroke(Red, 6); p.Circle(100, 100, 80 + step % 2); }) { Width = 200, Height = 200 })),
        ("draw-arcs", () => Draw(step => new Shape((p, _) => { p.Stroke = new Stroke(Red, 6); p.Arc(new Point(100, 100), 80 + step % 2, 0, 270); }) { Width = 200, Height = 200 })),
        ("draw-shadows-that-change-color", () => Draw(step => new Container([.. Enumerable.Range(0, 20).Select(i => new Container { Position = PositionType.Absolute, Left = i * 8, Top = i * 8, Width = 20, Height = 20, BoxShadow = new BoxShadow(0, 0, 8, Color.Rgb(step % 255, 0, 0)) })]))),
        ("draw-pictures", () => { var picture = Fill(Red, 64, 64); return Draw(step => new Image(picture) { Width = 150 + step % 2, Height = 150 }); }),
        ("parse-colors-and-lengths", () => () => { Color.Parse("#336699"); Color.TryParse("hsl(120, 50%, 50%)", out _); Length.Parse("1.5rem"); Length.TryParse("wide", out _); }),
        ("parse-a-path", () => { var text = "M0 0" + string.Concat(Enumerable.Range(0, 100).Select(i => $" C{i} 1 2 {i} 5 6")); return () => VectorPath.Parse(text); }),
        ("parse-an-svg", () => { var text = "<svg viewBox=\"0 0 100 100\">" + string.Concat(Enumerable.Range(0, 100).Select(i => $"<rect x=\"{i}\" width=\"5\" height=\"5\" fill=\"red\"/>")) + "</svg>"; return () => SvgSource.Parse(text); }),
        ("decode-a-picture", () => { var bytes = Fill(Red, 128, 128).EncodePng(); return () => ImageSource.FromBytes(bytes).Dispose(); }),
        ("edit-a-document", () => { var document = new TextDocument(string.Concat(Enumerable.Repeat("line\n", 1000))); return () => { document.Apply(new TextChange(new TextRange(2500, 0), "a")); document.Undo(); }; }),
        ("many-layouts-of-one-text", () => { var width = 0; return () => Text.Measure("some words that wrap over a few lines", null, 100 + width++ % 50); }),
    ];
}
