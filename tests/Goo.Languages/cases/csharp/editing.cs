using System.Text;
using Goo;
using Goo.Embedding;
using static Kit;

// Text selection, composition, commands and drags in more depth.
static class Editing
{
    private static readonly Color Red = Color.Rgb(255, 0, 0);

    private static (HeadlessWindowHost, TextEditorController) Edit(string text, Action<TextEditor>? change = null)
    {
        var editor = new TextEditorController(text);
        var host = Show(() =>
        {
            var view = new TextEditor(editor) { AutoFocus = true, Width = 300, Height = 200, FontFamily = "Test", FontSize = 20 };
            change?.Invoke(view);
            return view;
        });
        host.RenderFrame();
        return (host, editor);
    }

    private static string State(TextEditorController editor) =>
        $"{editor.Document.GetText().Replace("\n", "|")}[{editor.Selection.Anchor.Offset}-{editor.Selection.Active.Offset}]";

    private static string State(HeadlessWindowHost host) => host.Input.Editor is { } now ? $"{now.Text}[{now.SelectionStart}-{now.SelectionEnd}]" : "none";

    private static string Composed(HeadlessWindowHost host) => host.Input.Editor is { CompositionStart: >= 0 } now ? now.Text[now.CompositionStart..now.CompositionEnd] : "none";

    // The text that a mouse selects between two places, copied to the clipboard of the test window.
    private static string Copied(Func<Blob> build, Action<HeadlessWindowHost> select)
    {
        var host = Show(() => new Container(build()) { AlignItems = AlignItems.Start });
        host.RenderFrame();
        select(host);
        return host.Window!.Input.SelectedText is { Length: > 0 } text ? text.Replace("\n", "|") : "nothing";
    }

    private static Text Words(string text = "one two three", ElementHandle? box = null) => new(text) { Selectable = true, Handle = box, FontFamily = "Test", FontSize = 20 };

    public static readonly (string, Func<string>)[] Cases =
    [
        ("composition-in-an-editor", () =>
        {
            var (host, editor) = Edit("abcdef");
            editor.Selection = new TextSelection(1, 3);
            host.Input.SetComposition("xyz", 1, 1);
            host.RenderFrame();
            var first = Join(State(editor), editor.Composition?.Text, Composed(host));
            host.Input.SetComposition("w", 1, 0);
            host.Input.FinishComposition();
            host.RenderFrame();
            var done = Join(State(editor), editor.Composition is null);
            Press(host, Key.Z, KeyModifiers.Primary);
            return Join(first, done, State(editor));
        }),
        ("composition-is-canceled", () =>
        {
            var (host, editor) = Edit("abc");
            host.Input.SetComposition("x", 1, 0);
            var asked = host.Input.CancelComposition();
            host.RenderFrame();
            return Join(asked, State(editor), host.Input.CancelComposition(), host.Input.FinishComposition(), editor.Document.CanUndo);
        }),
        ("composition-of-existing-text", () =>
        {
            var (host, editor) = Edit("hello world");
            var set = host.Input.SetCompositionRange(6, 11);
            var text = editor.Composition?.Text;
            host.Input.SetComposition("there", 5, 0);
            host.Input.CommitText("there!");
            host.RenderFrame();
            return Join(set, text, State(editor), host.Input.SetCompositionRange(5, 99), host.Input.SetCompositionRange(3, 1));
        }),
        ("composition-and-nearby-text", () =>
        {
            var (host, editor) = Edit("abcdef");
            editor.Selection = new TextSelection(3, 3);
            host.Input.SetComposition("xy", 2, 0);
            var asked = host.Input.DeleteSurroundingText(1, 2);
            host.RenderFrame();
            var during = Join(asked, State(editor), editor.Composition?.Text);
            host.Input.CommitText("z");
            host.RenderFrame();
            return Join(during, State(editor));
        }),
        ("composition-in-a-field", () =>
        {
            var log = "";
            var host = Show(() => new TextEntry { AutoFocus = true, DefaultValue = "abcdef", OnChange = value => log += value + "," });
            host.RenderFrame();
            var set = host.Input.SetCompositionRange(1, 3);
            var during = Composed(host);
            host.Input.SetComposition("X", 1, 0);
            host.Input.DeleteSurroundingText(1, 1);
            host.Input.FinishComposition();
            host.RenderFrame();
            var done = State(host);
            host.Input.SetComposition("q", 1, 0);
            host.Input.CancelComposition();
            host.RenderFrame();
            return Join(set, during, done, State(host), log);
        }),
        ("composition-in-a-field-with-a-fixed-value", () =>
        {
            var host = Show(() => new TextEntry("abc", _ => { }) { AutoFocus = true });
            host.RenderFrame();
            host.Input.SetComposition("x", 1, 0);
            host.RenderFrame();
            var during = State(host);
            host.Input.CommitText("x");
            Frames(host, 2);
            return Join(during, State(host));
        }),
        ("composition-in-read-only-text", () =>
        {
            var (host, editor) = Edit("abc", view => view.ReadOnly = true);
            host.Input.CommitText("y");
            return Join(host.Input.SetComposition("x", 1, 0), host.Input.DeleteSurroundingText(1, 1), State(editor));
        }),
        ("keys-while-composing", () =>
        {
            var log = "";
            var host = Show(() => new Container(new TextEntry { AutoFocus = true }) { OnKeyDown = e => { log += $"{e.IsComposing}:{e.Is(Key.F5)} "; return false; } });
            host.RenderFrame();
            Press(host, Key.F5);
            host.Input.SetComposition("x", 1, 0);
            host.RenderFrame();
            Press(host, Key.F5);
            return log;
        }),
        ("focus-lost-while-composing", () =>
        {
            var other = new ElementHandle();
            var text = "";
            var host = Show(() => new Column(new TextEntry { AutoFocus = true, OnChange = value => text = value }, new Button { Handle = other }));
            host.RenderFrame();
            host.Input.SetComposition("ab", 2, 0);
            host.RenderFrame();
            other.Focus();
            Frames(host, 2);
            return Join($"[{text}]", host.Input.Editor is null, other.IsFocused);
        }),
        ("password-with-emoji", () =>
        {
            string Picture(string value) => Convert.ToHexString(Show(() => new TextEntry { Password = true, DefaultValue = value, Width = 300, FontFamily = "Test" }).Capture().Pixels);
            double End(string value) { var host = Show(() => new TextEntry { AutoFocus = true, Password = true, DefaultValue = value, Width = 300, FontFamily = "Test" }); Press(host, Key.End); return host.Input.Editor!.Value.CaretArea.X; }
            return Join(Picture("a👍🏽b") == Picture("abc"), Picture("abcd") == Picture("abc"), End("a👍🏽b") == End("abc"));
        }),
        ("select-with-the-mouse", () => Copied(() => Words(), host => { Down(host, 1, 10); Move(host, 200, 10); Up(host, 200, 10); })),
        ("select-a-word-and-a-line", () =>
        {
            void Clicks(HeadlessWindowHost host, int count) { for (var i = 0; i < count; i++) { Down(host, 50, 10); Up(host, 50, 10); } }
            return Join(Copied(() => Words("one twotwo three\nnext"), host => Clicks(host, 2)), Copied(() => Words("one twotwo three\nnext"), host => Clicks(host, 3)), Copied(() => Words("one twotwo three\nnext"), host => { Clicks(host, 1); Down(host, 50, 10); Move(host, 100, 10); Up(host, 100, 10); }));
        }),
        ("select-with-keys", () => Copied(() => Words(), host =>
        {
            Down(host, 1, 10); Move(host, 20, 10); Up(host, 20, 10);
            Press(host, Key.Right, KeyModifiers.Shift);
            Press(host, Key.End, KeyModifiers.Shift);
        })),
        ("select-with-shift-and-a-click", () => Copied(() => Words(), host =>
        {
            Down(host, 1, 10); Up(host, 1, 10);
            host.Input.PointerPress(1, PointerDevice.Mouse, 100, 10, PointerButton.Primary, KeyModifiers.Shift, 1);
            host.Input.PointerRelease(1, PointerDevice.Mouse, 100, 10, PointerButton.Primary, KeyModifiers.Shift, 0);
            host.RenderFrame();
        })),
        ("select-over-several-texts", () => Copied(() => new Column(Words("first"), new Container(Words("second")), Words("third")), host => { Down(host, 15, 5); Move(host, 25, 60); Up(host, 25, 60); })),
        ("select-and-scroll", () =>
        {
            var area = new ElementHandle();
            var host = Show(() => new Container([.. Enumerable.Range(0, 40).Select(i => Words($"line {i}"))]) { Handle = area, Height = 100, Overflow = Overflow.Scroll });
            Down(host, 5, 10);
            Move(host, 30, 140);
            Frames(host, 60);
            Up(host, 30, 140);
            return Join(area.ScrollOffset.Y > 50, host.Window!.Input.SelectedText.Contains("line 5"));
        }),
        ("select-in-a-turned-text", () => Copied(() => new Container(Words()) { Margin = 100, Transform = Transform.Rotation(90) }, host => { for (var y = 60; y < 260; y += 20) { if (y == 60) Down(host, 160, y); else Move(host, 160, y); } Up(host, 160, 240); }) is "nothing" ? "nothing" : "some text"),
        ("words-in-an-editor-by-mouse", () =>
        {
            var (host, editor) = Edit("one twotwo three\nnext line");
            Down(host, 60, 10); Up(host, 60, 10); Down(host, 60, 10);
            var word = State(editor);
            Move(host, 130, 10); Up(host, 130, 10);
            var more = State(editor);
            Down(host, 20, 40); Up(host, 20, 40); Down(host, 20, 40); Up(host, 20, 40); Down(host, 20, 40); Up(host, 20, 40);
            return Join(word, more, State(editor));
        }),
        ("position-in-a-field-and-an-editor", () =>
        {
            ElementHandle field = new(), editor = new();
            Show(() => new Column(new TextEntry { Handle = field, DefaultValue = "one two", Width = 200, FontFamily = "Test", FontSize = 20 }, new TextEditor(new TextEditorController("one\ntwo")) { Handle = editor, Width = 200, Height = 100, FontFamily = "Test", FontSize = 20 })).RenderFrame();
            string Rects(ElementHandle box, int length) => $"{box.GetTextRangeRects(new TextRange(0, length)).Count}";
            var caret = editor.GetTextCaretRect(5)!.Value;
            return Join(field.GetTextPositionAt(new Point(2, 10), TextCoordinateSpace.Element)?.Offset, field.GetTextPositionAt(new Point(190, 10), TextCoordinateSpace.Element)?.Offset, Rects(field, 3), editor.GetTextPositionAt(new Point(caret.X, caret.Y + 2))?.Offset, Rects(editor, 6), Rects(editor, 0),
                editor.GetTextCaretRect(99) is null, field.GetTextRangeRects(new TextRange(0, 99)).Count);
        }),
        ("text-of-both-directions", () =>
        {
            var box = new ElementHandle();
            var host = Show(() => new TextEntry { Handle = box, AutoFocus = true, DefaultValue = "ab אבג cd", Width = 300, FontSize = 20 });
            Press(host, Key.Home);
            var visited = new SortedSet<int>();
            for (var i = 0; i < 15; i++) { Press(host, Key.Right); visited.Add(host.Input.Editor!.Value.SelectionStart); }
            return Join(string.Join(",", visited), host.Input.Editor!.Value.SelectionStart, box.GetTextRangeRects(new TextRange(1, 4)).Count);
        }),
        ("lines-that-break-at-numbers", () =>
        {
            double Least(string text) { var box = new ElementHandle(); Show(() => new Container(new Text(text) { Handle = box, Width = Length.MinContent, FontFamily = "Test", FontSize = 20 }) { AlignItems = AlignItems.Start }); return box.BorderBox.Width; }
            // The longest part that stays on one line.
            return Join(new[] { ("a 12.5% b", "12.5%"), ("$1,000.50 x", "$1,000.50"), ("i (MM) i", "(MM)"), ("MM-ii c", "MM-"), ("i “MM” i", "“MM”"), ("i M\u00a0M i", "M\u00a0M"), ("i 2024-12-26 i", "2024-12-26"), ("日本語", "日") }.Select(pair => (object)(Math.Abs(Least(pair.Item1) - Least(pair.Item2)) <= 1)).ToArray());
        }),
        ("rich-text-that-is-cut", () => { string Cut(string text, Direction direction) { var box = new ElementHandle(); Show(() => new Text(new TextSpan(text), new TextSpan(" more words here")) { Handle = box, Width = 80, Direction = direction, TextWrap = TextWrap.NoWrap, TextTrimming = TextTrimming.Ellipsis, FontSize = 20 }); return Box(box); } return Join(Cut("some", Direction.LeftToRight).Split(',')[2], Cut("אבג", Direction.RightToLeft).Split(',')[2]); }),
        ("text-that-fades-out", () => { string At(TextTrimming trimming) { var host = Show(() => new Container(new Text("MMMMMMMMMMMMMMMM") { Width = 100, TextWrap = TextWrap.NoWrap, TextTrimming = trimming, FontFamily = "Test", FontSize = 40, FontWeight = 900, Color = Color.Black }) { BackgroundColor = Color.White, AlignItems = AlignItems.Start }, 200, 60); var picture = host.Capture(); int Dark(int from, int to) { var dark = 0; for (var x = from; x < to; x++) for (var y = 0; y < 60; y++) if (string.CompareOrdinal(Pixel(picture, x, y), "303030") < 0) dark++; return dark; } return Join(Dark(0, 60) > 100, Dark(92, 100) > 10, Dark(101, 200)); } return Join(At(TextTrimming.Fade), At(TextTrimming.None)); }),
        ("placeholder-that-changes", () =>
        {
            var words = new State<string>("first");
            var host = Show(() => new Column(new TextEntry { Placeholder = words.Value }, new TextEditor(new TextEditorController()) { Placeholder = words.Value, Height = 50 }));
            host.RenderFrame();
            var before = Convert.ToHexString(host.Capture().Pixels);
            words.Value = "second";
            Frames(host, 2);
            return Join(before != Convert.ToHexString(host.Capture().Pixels));
        }),
        ("editor-up-and-down", () =>
        {
            var (host, editor) = Edit("a long first line\nab\n\nanother long line");
            editor.Selection = new TextSelection(9, 9);
            var log = "";
            foreach (var key in new[] { Key.Down, Key.Down, Key.Down, Key.Down, Key.Up, Key.Up, Key.Up, Key.Up }) { Press(host, key); log += editor.Selection.Active.Offset + " "; }
            return log;
        }),
        ("editor-over-replaced-text", () =>
        {
            var editor = new TextEditorController("one two three");
            var layer = new TextPresentationLayer(editor.Document);
            var host = Show(() => new TextEditor(editor) { Layers = [layer], AutoFocus = true, Width = 300, Height = 100, FontFamily = "Test", FontSize = 20 });
            layer.SetReplacement("r", new TextRange(4, 3), "2");
            Frames(host, 2);
            var log = "";
            Press(host, Key.Home, KeyModifiers.Primary);
            for (var i = 0; i < 7; i++) { Press(host, Key.Right); log += editor.Selection.Active.Offset + " "; }
            Press(host, Key.Left);
            Press(host, Key.Left);
            Press(host, Key.Left, KeyModifiers.Shift);
            return Join(log, State(editor));
        }),
        ("layers-follow-the-edits", () =>
        {
            var document = new TextDocument("one two three four");
            var layer = new TextPresentationLayer(document);
            layer.SetStyle("one", new TextRange(0, 3), new Style { FontWeight = 700 });
            layer.SetStyle("three", new TextRange(8, 5), new Style { FontWeight = 700 });
            layer.SetStyle("four", new TextRange(14, 4), new Style { FontWeight = 700 });
            layer.SetHiddenRange("hidden", new TextRange(4, 3));
            string Now() => string.Join(",", layer.GetStyles().Select(s => $"{s.Key}:{s.Range.Start}+{s.Range.Length}"));
            document.Apply(new TextChange(new TextRange(10, 1), "XY"));
            var cut = Now();
            document.Apply(new TextChange(new TextRange(0, 8), ""));
            var gone = Now();
            var hidden = layer.RemoveProjection("hidden");
            document.Undo();
            return Join(cut, gone, hidden, layer.GetStyles()[0].Range.Length, layer.GetStyles()[2].Range.Start, document.GetText());
        }),
        ("undo-gives-a-style-its-range-back", () =>
        {
            var document = new TextDocument("one two three four");
            var layer = new TextPresentationLayer(document);
            layer.SetStyle("three", new TextRange(8, 5), new Style { FontWeight = 700 });
            document.Apply(new TextChange(new TextRange(10, 6), "XY"));
            document.Undo();
            var range = layer.GetStyles()[0].Range;
            return Join(document.GetText(), range.Start, range.Length);
        }),
        ("layers-that-overlap", () =>
        {
            var editor = new TextEditorController("one two three");
            TextPresentationLayer a = new(editor.Document), b = new(editor.Document);
            a.SetReplacement("a", new TextRange(0, 5), "x");
            b.SetHiddenRange("b", new TextRange(4, 3));
            return Join(Error(() => a.SetHiddenRange("c", new TextRange(3, 4))), Error(() => Show(() => new TextEditor(editor) { Layers = [a, b] })), Error(() => a.SetStyle("s", new TextRange(10, 9), new Style())), Error(() => new TextEditor(editor) { Layers = [new TextPresentationLayer(new TextDocument())] }));
        }),
        ("editor-in-rich-text", () =>
        {
            var editor = new TextEditorController("plain");
            var layer = new TextPresentationLayer(editor.Document);
            var host = Windows.Open(() => new TextEditor(editor) { RichTextLayer = layer, Layers = [layer], AutoFocus = true, Width = 300, Height = 100 });
            host.Clip = RichTextCodec.Write(new RichTextFragment("bold", [new TextStyleRange("k", new TextRange(1, 2), new Style { FontWeight = 700 })]));
            editor.Selection = new TextSelection(5, 5);
            host.Window!.Input.Execute(TextCommand.PasteFromClipboard());
            SpinWait.SpinUntil(() => { host.Pump(); return editor.Document.Length > 5; }, 3000);
            var style = layer.GetStyles().Single(s => s.Style.FontWeight == 700);
            editor.Selection = new TextSelection(4, 8);
            editor.Execute(new TextCommand(TextCommandKind.Copy));
            SpinWait.SpinUntil(() => { host.Pump(); return host.Clip!.Representations.Any(r => Encoding.UTF8.GetString(r.Bytes.Span).Contains("nbol")); }, 1000);
            var copied = host.Clip!.Representations.Select(r => RichTextCodec.TryRead(r.ContentType, r.Bytes)).First(r => r is { Styles.Count: > 0 })!;
            editor.Execute(new TextCommand(TextCommandKind.Cut));
            SpinWait.SpinUntil(() => { host.Pump(); return editor.Document.Length < 9; }, 3000);
            return Join(style.Range.Start, style.Range.Length, copied.Text, copied.Styles.Count, State(editor));
        }),
        ("drag-goes-on-after-escape", () => Drag(host => Press(host, Key.Escape))),
        ("drag-is-canceled-by-code", () => Drag(host => { host.Input.CancelDrag(); host.RenderFrame(); })),
        ("drag-over-nothing", () => Drag(host => { Move(host, 350, 250); Up(host, 350, 250); })),
        ("drag-with-keys-held", () =>
        {
            var log = new List<string>();
            var host = Show(() => new Row(
                new Container { Width = 100, Height = 100, DragSource = new DragSource(_ => new DragData("item", DragEffect.Copy | DragEffect.Move), e => log.Add($"end:{e.Effect}")) },
                new Container { Width = 100, Height = 100, DropTarget = new DropTarget(e => e.Modifiers.HasFlag(KeyModifiers.Shift) ? DragEffect.Move : DragEffect.Copy) }));
            Down(host, 50, 50);
            Move(host, 80, 50);
            Move(host, 150, 50);
            host.Input.KeyPress(Key.ShiftLeft, KeyModifiers.Shift);
            host.RenderFrame();
            host.Input.PointerRelease(1, PointerDevice.Mouse, 150, 50, PointerButton.Primary, KeyModifiers.Shift, 0);
            host.RenderFrame();
            return string.Join(" ", log);
        }),
        ("drag-target-that-goes-away", () =>
        {
            var there = new State<bool>(true);
            var log = new List<string>();
            var host = Show(() => new Row(
                new Container { Width = 100, Height = 100, DragSource = new DragSource(_ => new DragData("item", DragEffect.Copy), e => log.Add($"end:{e.Kind}")) },
                there.Value ? new Container { Width = 100, Height = 100, DropTarget = new DropTarget(_ => DragEffect.Copy, e => { if (e.Kind != DragEventKind.Move) log.Add($"{e.Kind}"); }) } : new Container()));
            Down(host, 50, 50);
            Move(host, 80, 50);
            Move(host, 150, 50);
            there.Value = false;
            Frames(host, 2);
            Up(host, 150, 50);
            return string.Join(" ", log);
        }),
        ("fast-touch-keeps-scrolling", () =>
        {
            var area = new ElementHandle();
            var host = Show(() => new Container(new Container { Height = 5000, FlexShrink = 0 }) { Handle = area, Height = 200, Overflow = Overflow.Scroll });
            Down(host, 50, 180, PointerDevice.Touch);
            for (var y = 160; y >= 40; y -= 20) Move(host, 50, y, PointerDevice.Touch);
            var held = area.ScrollOffset.Y;
            Up(host, 50, 40, PointerDevice.Touch);
            Frames(host, 10);
            var moving = area.ScrollOffset.Y;
            Down(host, 50, 100, PointerDevice.Touch);
            var stopped = area.ScrollOffset.Y;
            Frames(host, 10);
            return Join(held > 50, moving >= held, area.ScrollOffset.Y == stopped);
        }),
        ("touch-past-the-start", () =>
        {
            var area = new ElementHandle();
            var host = Show(() => new Container(new Container { Height = 500, FlexShrink = 0 }) { Handle = area, Height = 200, Overflow = Overflow.Scroll });
            Down(host, 50, 20, PointerDevice.Touch);
            for (var y = 40; y <= 180; y += 20) Move(host, 50, y, PointerDevice.Touch);
            var pulled = area.ScrollOffset.Y;
            host.Capture();
            Up(host, 50, 180, PointerDevice.Touch);
            Frames(host, 120);
            return Join(N(pulled), N(area.ScrollOffset.Y), host.NextFrameDelay is null);
        }),
        ("scrollbar-that-hides", () =>
        {
            var bar = new Scrollbar { ThumbColor = Red, Thickness = 20, HideDelay = TimeSpan.FromMilliseconds(100), FadeDuration = TimeSpan.FromMilliseconds(100) };
            var host = Show(() => new Container(new Container { Height = 500, FlexShrink = 0, BackgroundColor = Color.White }) { Width = 100, Height = 100, Overflow = Overflow.Scroll, Scrollbar = bar }, 100, 100);
            string Bar() { var picture = host.Capture(); return Enumerable.Range(0, 100).Any(y => Pixel(picture, 92, y) != "ffffff") ? "shown" : "hidden"; }
            host.Input.PointerWheel(50, 50, 0, -1, KeyModifiers.None);
            host.RenderFrame();
            var log = Bar();
            Wait(host, () => host.NextFrameDelay is null);
            return Join(log, Bar());
        }),
    ];

    private static string Drag(Action<HeadlessWindowHost> finish)
    {
        var log = new List<string>();
        var host = Show(() => new Row(
            new Container { Width = 100, Height = 100, DragSource = new DragSource(_ => new DragData("item", DragEffect.Copy), e => log.Add($"end:{e.Kind}:{e.Effect}")) },
            new Container { Width = 100, Height = 100, DropTarget = new DropTarget(_ => DragEffect.Copy, e => { if (e.Kind != DragEventKind.Move) log.Add($"{e.Kind}"); }) }));
        Down(host, 50, 50);
        Move(host, 80, 50);
        Move(host, 150, 50);
        finish(host);
        Up(host, 150, 50);
        return string.Join(" ", log);
    }
}
