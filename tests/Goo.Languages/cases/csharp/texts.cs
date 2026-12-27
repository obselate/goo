using Goo;
using Goo.Embedding;
using static Kit;

static class Texts
{
    private static readonly Style Test = new() { FontFamily = "Test", FontSize = 20 };

    private static Text Make(string content, Action<Text>? change = null)
    {
        var text = new Text(content) { FontFamily = "Test", FontSize = 20 };
        change?.Invoke(text);
        return text;
    }

    private static string Size(Func<Text> build, double width = 400)
    {
        var box = new ElementHandle();
        Show(() => { var text = build(); text.Handle = box; return new Container(text) { Width = width, AlignItems = AlignItems.Start }; });
        return $"{N(box.BorderBox.Width)}x{N(box.BorderBox.Height)}";
    }

    // A focused text field and what it reports.
    private static string Field(Action<TextEntry> change, Action<HeadlessWindowHost> act)
    {
        var log = "";
        var host = Show(() =>
        {
            var field = new TextEntry { AutoFocus = true, Width = 200, FontFamily = "Test", OnChange = value => log += $"{value} " };
            change(field);
            return field;
        });
        host.RenderFrame();
        act(host);
        host.RenderFrame();
        return Join(log.TrimEnd(), "=", host.Input.Editor!.Value.Text, host.Input.Editor.Value.SelectionStart, host.Input.Editor.Value.SelectionEnd);
    }

    // An editor after some commands: its text and selection.
    private static string Edit(string text, Action<TextEditorController> act, Action<TextEditor>? change = null)
    {
        var editor = new TextEditorController(text);
        var host = Show(() =>
        {
            var view = new TextEditor(editor) { AutoFocus = true, Width = 300, Height = 200, FontFamily = "Test", FontSize = 20 };
            change?.Invoke(view);
            return view;
        });
        host.RenderFrame();
        act(editor);
        host.RenderFrame();
        return Join(editor.Document.GetText().Replace("\n", "/").Replace("\t", ">"), editor.Selection.Anchor.Offset, editor.Selection.Active.Offset);
    }

    private static void Do(TextEditorController editor, params TextCommandKind[] commands)
    {
        foreach (var command in commands) editor.Execute(new TextCommand(command));
    }

    public static readonly (string, Func<string>)[] Cases =
    [
        ("text-size", () => Join(Size(() => Make("word")), Size(() => Make("")), Size(() => Make("one\ntwo")), Size(() => Make("word", t => t.FontSize = 40)))),
        ("text-line-height", () => Join(Size(() => Make("a", t => t.LineHeight = 2)), Size(() => Make("a\nb", t => t.LineHeight = 1)))),
        ("text-spacing", () => Join(Size(() => Make("abcd", t => t.LetterSpacing = 5)), Size(() => Make("abcd")))),
        ("text-wraps", () => Join(Size(() => Make("one two three four")), Size(() => Make("one two three four"), 80), Size(() => Make("one two three four", t => t.TextWrap = TextWrap.NoWrap), 80).Split('x')[1])),
        ("text-long-word", () => Size(() => Make("abcdefghijklmnopqrstuvwxyz"), 80)),
        ("text-line-limit", () => Join(Size(() => Make("one two three four", t => t.TextMaxLines = 2), 80), Size(() => Make("one two three four", t => { t.TextMaxLines = 1; t.TextTrimming = TextTrimming.Ellipsis; }), 80))),
        ("text-same-width-as-measured", () =>
        {
            var box = new ElementHandle();
            Show(() => new Container(Make("Measured text", t => t.Handle = box)) { AlignItems = AlignItems.Start });
            return Join(Text.Measure("Measured text", Test).Width == box.BorderBox.Width, N(Text.Measure("one two three", Test, 60).Height / Text.Measure("one", Test).Height));
        }),
        ("text-align", () => string.Join(" ", new[] { TextAlign.Left, TextAlign.Center, TextAlign.Right, TextAlign.Start, TextAlign.End }.Select(align =>
        {
            var box = new ElementHandle();
            Show(() => Make("ab", t => { t.Handle = box; t.Width = 200; t.TextAlign = align; }));
            return N(Math.Round(box.GetTextRangeRects(new TextRange(0, 2))[0].X));
        }))),
        ("text-transform", () =>
        {
            string Width(string text, TextTransform change) => Size(() => Make(text, t => t.TextTransform = change));
            return Join(Width("abc", TextTransform.Uppercase) == Width("ABC", TextTransform.None), Width("ABC", TextTransform.Lowercase) == Width("abc", TextTransform.None), Width("abc", TextTransform.None) == Width("ABC", TextTransform.None));
        }),
        ("text-weight-and-spans", () =>
        {
            var plain = Size(() => Make("wide"));
            return Join(Size(() => Make("wide", t => t.FontWeight = 900)) != plain, Size(() => { var t = new Text("wi", new TextSpan("de", new Style { FontWeight = 900 })) { FontFamily = "Test", FontSize = 20 }; return t; }) != plain,
                Size(() => new Text("wi", new TextSpan("de")) { FontFamily = "Test", FontSize = 20 }) == plain);
        }),
        ("text-positions", () =>
        {
            var box = new ElementHandle();
            Show(() => new Container(Make("one two", t => t.Handle = box)) { Padding = 10, AlignItems = AlignItems.Start });
            var start = box.GetTextCaretRect(0)!.Value;
            var end = box.GetTextCaretRect(7)!.Value;
            return Join(N(start.X), N(box.GetTextCaretRect(0, TextCoordinateSpace.Element)!.Value.X), Math.Abs(end.X - box.RawBorderBox.Right) < 1, box.GetTextPositionAt(new Point(start.X, 15))!.Value.Offset, box.GetTextPositionAt(new Point(390, 15))!.Value.Offset, box.GetTextRangeRects(new TextRange(0, 7)).Count);
        }),
        ("text-rects-over-lines", () => { var box = new ElementHandle(); Show(() => new Container(Make("one two three four", t => t.Handle = box)) { Width = 80 }); return $"{box.GetTextRangeRects(new TextRange(0, 18)).Count}"; }),
        ("text-color-and-decoration", () =>
        {
            string Dark(Action<Text> change) { var picture = Show(() => new Container(Make("lllll", change)) { Width = 100, Height = 40, BackgroundColor = Color.White }).Capture(); var dark = 0; for (var i = 0; i < picture.Pixels.Length; i += 4) if (picture.Pixels[i] < 128) dark++; return $"{dark}"; }
            var plain = int.Parse(Dark(t => t.Color = Color.Black));
            return Join(plain > 0, int.Parse(Dark(t => { t.Color = Color.Black; t.TextDecoration = TextDecoration.Underline; })) > plain, int.Parse(Dark(t => t.Color = Color.White)), int.Parse(Dark(t => { t.Color = Color.White; t.TextShadow = new TextShadow(2, 2, 0, Color.Black); })) > 0,
                int.Parse(Dark(t => { t.Color = Color.White; t.TextStrokeColor = Color.Black; t.TextStrokeWidth = 2; })) > 0);
        }),
        ("text-span-background", () =>
        {
            var picture = Show(() => new Container(new Text(new TextSpan("  ", new Style { BackgroundColor = Color.Rgb(255, 0, 0) }), "  ") { FontFamily = "Test", FontSize = 40 }) { Width = 200, Height = 60, BackgroundColor = Color.White }).Capture();
            return Join(Pixel(picture, 4, 20), Pixel(picture, 150, 20));
        }),
        ("text-link", () =>
        {
            var clicks = 0;
            var host = Show(() => new Text("go ", new TextSpan("here", null, () => clicks++)) { FontFamily = "Test", FontSize = 40 });
            Click(host, 5, 20);
            var outside = clicks;
            Click(host, 90, 20);
            Press(host, Key.Tab);
            Press(host, Key.Enter);
            return Join(outside, clicks, host.Find(AccessibilityRole.Link)!.Name);
        }),
        ("text-from-right-to-left", () => { var box = new ElementHandle(); Show(() => Make("אבג", t => { t.Handle = box; t.Width = 200; t.Direction = Direction.RightToLeft; })); return Join(box.GetTextCaretRect(0)!.Value.X > box.GetTextCaretRect(3)!.Value.X); }),
        ("text-with-emoji", () => Edit("a👨‍👩‍👧b", editor => Do(editor, TextCommandKind.MoveDocumentEnd, TextCommandKind.MoveLeft, TextCommandKind.DeleteBackward))),
        ("font-sources", () =>
        {
            var path = "../../../Goo.Tests/Assets/VendSans-VariableFont_wght.ttf";
            var font = FontSource.FromMemory("Other", File.ReadAllBytes(path), 700, true);
            var before = font.IsRegistered;
            font.Register();
            var after = font.IsRegistered;
            var info = Join(font.Family, font.Weight, font.Italic);
            font.Dispose();
            return Join(before, after, info, font.IsDisposed, Error(() => FontSource.FromPath("None", "nothing.ttf")) != "None", Error(() => FontSource.FromMemory("Bad", [1, 2, 3]).Register()) != "None");
        }),
        ("field-types", () => Field(_ => { }, host => host.TypeText("ab"))),
        ("field-controlled-value", () => Field(field => field.Value = "fixed", host => host.TypeText("x"))),
        ("field-default-value", () => Field(field => field.DefaultValue = "start", host => { Press(host, Key.End); host.TypeText("!"); })),
        ("field-keys", () => Field(field => field.DefaultValue = "one two", host => { Press(host, Key.End); Press(host, Key.Backspace); Press(host, Key.Left, KeyModifiers.Shift); Press(host, Key.Home); Press(host, Key.Delete); Press(host, Key.Right, KeyModifiers.Shift); })),
        ("field-undo", () => Field(field => field.DefaultValue = "a", host => { Press(host, Key.End); host.TypeText("b"); Press(host, Key.Z, KeyModifiers.Primary); Press(host, Key.Z, KeyModifiers.Primary | KeyModifiers.Shift); })),
        ("field-select-all", () => Field(field => field.DefaultValue = "abc", host => { Press(host, Key.A, KeyModifiers.Primary); host.TypeText("z"); })),
        ("field-read-only", () => Field(field => { field.DefaultValue = "abc"; field.ReadOnly = true; }, host => { host.TypeText("z"); Press(host, Key.Backspace); })),
        ("field-submit", () => { var sent = ""; return Field(field => { field.DefaultValue = "abc"; field.OnSubmit = value => sent += value; }, host => Press(host, Key.Enter)) + " " + sent; }),
        ("field-line-breaks", () => Field(_ => { }, host => host.Window!.Input.Execute(new TextCommand(TextCommandKind.Paste, "a\nb\r\nc")))),
        ("field-password", () =>
        {
            var host = Show(() => new TextEntry { AutoFocus = true, DefaultValue = "secret", Password = true, Width = 200 });
            host.RenderFrame();
            var node = host.Find(AccessibilityRole.TextInput)!;
            return Join(node.Value, node.IsPassword, host.Input.Editor!.Value.IsPassword, host.Window!.Input.Execute(new TextCommand(TextCommandKind.Copy)));
        }),
        ("field-escape", () =>
        {
            var keys = "";
            var host = Show(() => new Container(new TextEntry { AutoFocus = true, DefaultValue = "a" }) { OnKeyDown = e => { keys += e.Key; return true; } });
            host.RenderFrame();
            host.TypeText("b");
            Press(host, Key.Escape);
            return Join(keys, host.Input.Editor!.Value.Text);
        }),
        ("field-cancel-edit", () => { var last = ""; var host = Show(() => new TextEntry { AutoFocus = true, DefaultValue = "a", OnChange = value => last = value }); host.RenderFrame(); host.TypeText("b"); var typed = last; host.Window!.Input.Execute(new TextCommand(TextCommandKind.CancelEdit)); host.RenderFrame(); return Join(typed, last, host.Input.Editor is null); }),
        ("field-composition", () => Field(field => field.DefaultValue = "x", host =>
        {
            Press(host, Key.End);
            host.Input.SetComposition("ka", 2, 0);
            host.RenderFrame();
            host.Input.CommitText("か");
        })),
        ("field-double-click", () => Field(field => field.DefaultValue = "one two", host => { Click(host, 5, 8); Click(host, 5, 8); })),
        ("field-placeholder", () =>
        {
            Blob Make(string value) => new Container(new TextEntry { DefaultValue = value, Placeholder = "████", PlaceholderColor = Color.Rgb(255, 0, 0), Color = Color.Rgb(0, 0, 255), FontFamily = "Test", FontSize = 40, Width = 200 });
            int Reds(string value) { var picture = Show(() => new Container(Make(value)) { Width = 300, Height = 100, BackgroundColor = Color.White }).Capture(); var reds = 0; for (var i = 0; i < picture.Pixels.Length; i += 4) if (picture.Pixels[i] > 200 && picture.Pixels[i + 1] < 50) reds++; return reds; }
            return Join(Reds("") > 0, Reds("x") > 0);
        }),
        ("field-options", () => { var host = Show(() => new TextEntry { AutoFocus = true, InputOptions = new TextInputOptions(InputPurpose.Email, EnterAction.Send, ["email"]) }); host.RenderFrame(); var options = host.Input.Editor!.Value.InputOptions!.Value; return Join(options.Purpose, options.EnterAction, options.AutofillHints[0]); }),
        ("editor-moves", () => string.Join(" | ", new[]
        {
            TextCommandKind.MoveLeft, TextCommandKind.MoveRight, TextCommandKind.MoveUp, TextCommandKind.MoveDown, TextCommandKind.MoveWordLeft, TextCommandKind.MoveWordRight, TextCommandKind.MoveLineStart, TextCommandKind.MoveLineEnd, TextCommandKind.MoveDocumentStart, TextCommandKind.MoveDocumentEnd
        }.Select(move => Edit("one two\nabc def\nxyz uvw", editor => { editor.Selection = new TextSelection(12, 12); Do(editor, move); }).Split(' ')[^1]))),
        ("editor-extends-the-selection", () => Edit("one two", editor => { editor.Execute(new TextCommand(TextCommandKind.MoveWordRight, extendSelection: true)); })),
        ("editor-deletes", () => string.Join(" | ", new[] { TextCommandKind.DeleteBackward, TextCommandKind.DeleteForward, TextCommandKind.DeleteWordBackward, TextCommandKind.DeleteWordForward }.Select(delete => Edit("one two six", editor => { editor.Selection = new TextSelection(5, 5); Do(editor, delete); })))),
        ("editor-selects", () => string.Join(" | ", new[] { TextCommandKind.SelectAll, TextCommandKind.SelectWord, TextCommandKind.SelectLine }.Select(select => Edit("one two\nabc", editor => { editor.Selection = new TextSelection(5, 5); Do(editor, select); })))),
        ("editor-undo-and-redo", () => Edit("a", editor =>
        {
            Do(editor, TextCommandKind.MoveDocumentEnd);
            editor.Execute(TextCommand.Insert("b"));
            editor.BreakUndoGroup();
            editor.Execute(TextCommand.Insert("c"));
            Do(editor, TextCommandKind.Undo, TextCommandKind.Undo, TextCommandKind.Redo);
        })),
        ("editor-indents", () => Join(
            Edit("a\nb", editor => { editor.Selection = new TextSelection(0, 3); Do(editor, TextCommandKind.Indent); }),
            Edit("a", editor => { editor.UseTabs = false; editor.IndentWidth = 2; Do(editor, TextCommandKind.InsertTab); }),
            Edit("\t\ta", editor => { editor.Selection = new TextSelection(3, 3); Do(editor, TextCommandKind.Outdent); }))),
        ("editor-overwrites", () => Edit("abc", editor => { Do(editor, TextCommandKind.ToggleOverwrite); editor.Execute(TextCommand.Insert("x")); })),
        ("editor-read-only", () => Edit("abc", editor => { editor.Execute(TextCommand.Insert("x")); Do(editor, TextCommandKind.Undo, TextCommandKind.Cut); }, view => view.ReadOnly = true)),
        ("editor-command-is-taken", () => { var taken = false; var result = Edit("abc", editor => taken = editor.Execute(TextCommand.Insert("x")), view => view.OnCommand = command => command.Kind == TextCommandKind.Insert); return Join(result, taken); }),
        ("editor-without-a-window", () =>
        {
            var editor = new TextEditorController("abc");
            return Join(editor.IsFocused, editor.Execute(TextCommand.Insert("x")), editor.Document.GetText(), editor.Execute(new TextCommand(TextCommandKind.Copy)), editor.Execute(new TextCommand(TextCommandKind.Cut)), editor.Document.GetText());
        }),
        ("editor-reports-changes", () => { var log = ""; Edit("abc", editor => editor.Execute(TextCommand.Insert("xy")), view => view.OnChange = change => log = Join(change.Changes[0].Range.Start, change.Changes[0].Range.Length, change.Changes[0].InsertedText, change.AfterVersion - change.BeforeVersion)); return log; }),
        ("editor-types-and-splits-lines", () =>
        {
            var editor = new TextEditorController();
            var host = Show(() => new TextEditor(editor) { AutoFocus = true, Width = 200, Height = 100 });
            host.RenderFrame();
            host.TypeText("ab");
            Press(host, Key.Enter);
            host.TypeText("c");
            Press(host, Key.Tab);
            return editor.Document.GetText().Replace("\n", "/").Replace("\t", ">");
        }),
        ("editor-tab-leaves-a-form", () => { var button = new ElementHandle(); var host = Show(() => new Column(new TextEditor(new TextEditorController()) { AutoFocus = true, AcceptsTab = false, Height = 50 }, new Button { Handle = button })); host.RenderFrame(); Press(host, Key.Tab); return $"{button.IsFocused}"; }),
        ("editor-scrolls-to-the-caret", () =>
        {
            var editor = new TextEditorController(string.Join("\n", Enumerable.Range(0, 200)));
            var box = new ElementHandle();
            var host = Show(() => new TextEditor(editor) { Handle = box, AutoFocus = true, Width = 200, Height = 100, FontFamily = "Test", FontSize = 20 });
            host.RenderFrame();
            editor.Execute(new TextCommand(TextCommandKind.MoveDocumentEnd));
            Frames(host, 60);
            return Join(box.IsAtEndY, box.ScrollOffset.Y > 1000);
        }),
        ("editor-line-heights", () =>
        {
            double Height(Blob view, ElementHandle box) { Show(() => new Container(view) { Width = 300, AlignItems = AlignItems.Start }); return box.BorderBox.Height; }
            ElementHandle a = new(), b = new();
            var text = Height(Make("one\ntwo", t => { t.Handle = a; t.LineHeight = 1.5; }), a);
            Show(() => new TextEditor(new TextEditorController("one\ntwo\nsix")) { Handle = b, Width = 300, Height = 300, FontFamily = "Test", FontSize = 20, LineHeight = 1.5 });
            return Join(N(text), N(b.GetTextCaretRect(4)!.Value.Y - b.GetTextCaretRect(0)!.Value.Y));
        }),
        ("editor-layers", () =>
        {
            var editor = new TextEditorController("one two three");
            var layer = new TextPresentationLayer(editor.Document);
            layer.SetStyle("bold", new TextRange(4, 3), new Style { FontWeight = 900 });
            var host = Show(() => new TextEditor(editor) { Layers = [layer], AutoFocus = true, Width = 300, Height = 100 });
            host.RenderFrame();
            editor.Execute(TextCommand.Insert("new "));
            var moved = layer.GetStyles()[0].Range.Start;
            return Join(moved, layer.RemoveStyle("bold"), layer.RemoveStyle("bold"), layer.GetStyles().Count);
        }),
        ("editor-hides-and-replaces", () =>
        {
            var editor = new TextEditorController("one two three");
            var layer = new TextPresentationLayer(editor.Document);
            var box = new ElementHandle();
            var host = Show(() => new TextEditor(editor) { Handle = box, Layers = [layer], Width = 300, Height = 100, FontFamily = "Test", FontSize = 20 });
            double End() { Frames(host, 2); return box.GetTextCaretRect(13)!.Value.X; }
            var plain = End();
            layer.SetHiddenRange("hide", new TextRange(3, 4));
            var hidden = End();
            layer.Remove("hide");
            layer.SetReplacement("replace", new TextRange(0, 3), "a much longer text");
            var replaced = End();
            layer.Clear();
            return Join(hidden < plain, replaced > plain, End() == plain, editor.Document.GetText());
        }),
        ("editor-shows-elements", () =>
        {
            var editor = new TextEditorController("one two\nthree");
            var layer = new TextPresentationLayer(editor.Document);
            ElementHandle inline = new(), block = new();
            layer.SetInlineSlot("inline", new TextRange(3, 1), new Container { Handle = inline, Width = 40, Height = 10 });
            layer.SetBlockSlot("block", new TextRange(8, 5), new Container { Handle = block, Height = 50 });
            Show(() => new TextEditor(editor) { Layers = [layer], Width = 300, Height = 200, FontFamily = "Test", FontSize = 20 }).RenderFrame();
            return Join(N(inline.BorderBox.Width), N(inline.BorderBox.Height), N(block.BorderBox.Height), block.BorderBox.Y > inline.BorderBox.Y);
        }),
        ("editor-password-purpose", () => Error(() => Show(() => new TextEditor(new TextEditorController()) { InputOptions = new TextInputOptions(InputPurpose.Password) }))),
        ("field-text-input-client", () => Error(() => Show(() => new TextEntry { Ime = new TextIme(_ => { }) }))),
        ("document-edits", () =>
        {
            var document = new TextDocument("one\ntwo");
            var versions = "";
            document.Changed += change => versions += $"{change.AfterVersion}";
            document.Apply(new TextChange(new TextRange(3, 1), " "));
            document.ApplyTransaction([new TextChange(new TextRange(0, 3), "1"), new TextChange(new TextRange(4, 3), "2")]);
            var text = document.GetText();
            document.Undo();
            return Join(text, "|", document.GetText(), document.CanUndo, document.CanRedo, versions.Length, document.Length, Error(() => document.Apply(new TextChange(new TextRange(50, 1), ""))));
        }),
        ("document-lines", () =>
        {
            var document = new TextDocument("one\r\ntwo\n\nfour");
            return Join(document.LineCount, document.GetLineText(1), document.GetLineRange(1).Start, document.GetLineIndex(6), document.GetLineText(2).Length, document.GetText(new TextRange(0, 3)));
        }),
        ("document-snapshot", () => { var document = new TextDocument("abc"); var old = document.Snapshot(); document.Apply(new TextChange(new TextRange(0, 1), "x")); return Join(old.GetText(), document.Snapshot().GetText(), old.Version < document.Version, old.LineCount, old.Length); }),
        ("document-undo-group", () =>
        {
            var document = new TextDocument();
            using (document.UndoGroup()) for (var i = 0; i < 3; i++) document.Apply(new TextChange(new TextRange(i, 0), $"{i}"));
            document.BreakUndoGroup();
            document.Apply(new TextChange(new TextRange(3, 0), "z"));
            document.Undo();
            var one = document.GetText();
            document.Undo();
            return Join(one, "|", document.GetText(), document.Redo(), document.GetText());
        }),
        ("rich-text-copy", () =>
        {
            var fragment = new RichTextFragment("one two", [new TextStyleRange(4, 3, new Style { FontWeight = 700 }, "bold")]);
            var data = RichTextCodec.Write(fragment);
            var read = data.Representations.Select(r => RichTextCodec.TryRead(r.ContentType, r.Bytes)).First(r => r != null && r.Styles.Count > 0)!;
            var bold = read.Styles.Single(s => s.Style.FontWeight == 700).Range;
            return Join(read.Text, bold.Start, bold.Length, RichTextCodec.TryRead("text/html", new byte[] { 255 })?.Styles.Count ?? -1, RichTextFragment.Empty.Text.Length);
        }),
        ("rich-text-paste", () =>
        {
            var editor = new TextEditorController("one ");
            var layer = new TextPresentationLayer(editor.Document);
            Show(() => new TextEditor(editor) { RichTextLayer = layer, Layers = [layer], Width = 200, Height = 100 });
            editor.Selection = new TextSelection(4, 4);
            var done = editor.ReplaceSelection(layer, "two", [new TextStyleRange(0, 3, new Style { FontWeight = 700 })]);
            return Join(done, editor.Document.GetText(), layer.GetStyles()[0].Range.Start, editor.Selection.Active.Offset);
        }),
    ];
}
