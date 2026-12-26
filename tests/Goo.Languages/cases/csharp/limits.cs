using Goo;
using static Kit;

static class Limits
{
    public static readonly (string, Func<string>)[] Cases =
    [
        ("tree-of-200-levels", () => { var box = new ElementHandle(); return Boxes(() => { Blob inner = new Container { Handle = box, Width = 5, Height = 5 }; for (var i = 0; i < 200; i++) inner = new Container(inner); return inner; }, box); }),
        ("cells-of-200-levels", () => { var box = new ElementHandle(); Func<Blob> build = () => new Container { Handle = box, Width = 5, Height = 5 }; for (var i = 0; i < 200; i++) { var inner = build; build = () => Cell.Mount(() => new Page(inner)); } return Boxes(build, box); }),
        ("line-of-2-million-characters", () => { var box = new ElementHandle(); Show(() => new Container(new Text(new string('a', 2_000_000)) { Handle = box, FontFamily = "Test", TextWrap = TextWrap.NoWrap }) { Width = 100, Overflow = Overflow.Hidden }); return $"{box.BorderBox.Height > 0}"; }),
        ("grid-of-70000-children", () => { var box = new ElementHandle(); return Boxes(() => new Container([.. Enumerable.Range(0, 70_000).Select(i => new Container { Handle = i == 69_999 ? box : null, Height = 1 })]) { Width = 400, Layout = new Grid(GridTrack.Repeat(100, GridTrack.Fixed(4))) }, box); }),
        ("grid-with-a-far-row", () => { var box = new ElementHandle(); return Boxes(() => new Container(Grid.Place(new Container { Handle = box, Width = 5, Height = 5 }, column: 3, row: 90_000)) { Width = 400, Layout = new Grid(GridTrack.Repeat(200, GridTrack.Fixed(2))) { AutoRows = GridTrack.Fixed(1) } }, box); }),
        ("svg-of-1000-paths", () =>
        {
            var paths = Enumerable.Range(0, 1000).Select(i => $"<path d='M{i % 900} {i * 7 % 900}{string.Concat(Enumerable.Range(0, 8).Select(j => $"c{(i + j * 17) % 90 - 30} {(i * 3 + j) % 90 - 30} {(i * 7 + j) % 90 - 30} {(i + j * 5) % 90 - 30} {(i * 11 + j) % 90 - 40} {(i * 13 + j) % 90 - 40}"))}z'/>");
            return N(SvgSource.Parse($"<svg viewBox='0 0 1000 1000'>{string.Concat(paths)}</svg>").ViewBoxWidth);
        }),
        ("twenty-rounded-clips", () => Colors(() => { Blob inner = new Container { Width = 100, Height = 100, BackgroundColor = Color.Black }; for (var i = 0; i < 20; i++) inner = new Container(inner) { Width = 100, Height = 100, BorderRadius = 20, Overflow = Overflow.Hidden }; return inner; }, 50, 50, 1, 1)),
        ("row-of-20000-children", () => { var box = new ElementHandle(); return Boxes(() => new Row([.. Enumerable.Range(0, 20_000).Select(i => new Container { Handle = i == 19_999 ? box : null, Width = 1, Height = 1, FlexShrink = 0 })]), box); }),
        ("list-of-a-million-rows", () =>
        {
            var list = new ElementHandle();
            var host = Show(() => new Virtual(1_000_000, 20, i => new Container { Height = 20 }) { Handle = list, Flex = 1 });
            list.ScrollToEnd();
            Frames(host, 60);
            return Join(list.IsAtEndY, N(list.ScrollRange.Y));
        }),
        ("editor-of-200000-lines", () =>
        {
            var editor = new TextEditorController(string.Concat(Enumerable.Repeat("line\n", 200_000)));
            Show(() => new TextEditor(editor) { Width = 200, Height = 100 });
            editor.Execute(new TextCommand(TextCommandKind.MoveDocumentEnd));
            editor.Execute(TextCommand.Insert("end"));
            return Join(editor.Document.LineCount, editor.Document.GetLineText(200_000));
        }),
        ("gradient-of-200-stops", () => Colors(() => new Container { Width = 200, Height = 10, BackgroundGradient = new LinearGradient(90, [.. Enumerable.Range(0, 200).Select(i => i < 100 ? Color.Black : Color.White)]) }, 10, 5, 190, 5)),
        ("shadows-of-one-box", () => Colors(() => new Container { Width = 10, Height = 10, BoxShadows = [.. Enumerable.Range(1, 100).Select(i => new BoxShadow(i, 0, 0, Color.Black))] }, 105, 5, 115, 5)),
        ("path-of-20000-lines", () => Colors(() => new Shape(VectorPath.Parse("M0 0" + string.Concat(Enumerable.Range(0, 20_000).Select(i => $" L{i % 100} {i / 200.0:0.##}")) + " L0 100 Z", 100, 100), Color.Black) { Width = 100, Height = 100 }, 10, 50, 150, 50)),
        ("text-of-5000-spans", () => { var text = new ElementHandle(); Show(() => new Text([.. Enumerable.Range(0, 5000).Select(i => new TextSpan("a ", new Style { FontWeight = i % 2 == 0 ? 400 : 700 }))]) { Handle = text, FontFamily = "Test" }); return $"{text.BorderBox.Height > 100}"; }),
        ("fifty-windows", () => { for (var i = 0; i < 50; i++) Show(() => new Text($"{i}")); return "open"; }),
        ("clicks-that-rebuild-10000-times", () => { var page = new Page(); var host = Show(page); for (var i = 0; i < 10_000; i++) { page.Redraw(); host.RenderFrame(); } return $"{page.Builds}"; }),
    ];
}
