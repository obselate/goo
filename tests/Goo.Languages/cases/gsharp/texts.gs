package GooCases

import Goo
import Goo.Embedding
import System
import System.IO
import System.Linq

shared class Texts {
    private let Test Style = Style{ FontFamily: "Test", FontSize: 20 }

    private func Make(content string, change Action[Text]? = nil) Text {
        let text = Text(content){ FontFamily = "Test", FontSize = 20 }
        change?.Invoke(text)
        return text
    }

    private func Size(build Func[Text], width float64 = 400) string {
        let box = ElementHandle{}
        Show(() -> {
            let text = build()
            text.Handle = box
            return Container{ Width: width, AlignItems: AlignItems.Start, text }
        })
        return "${N(box.BorderBox.Width)}x${N(box.BorderBox.Height)}"
    }

    // A focused text field and what it reports.
    private func Field(change Action[TextEntry], act Action[HeadlessWindowHost]) string {
        var log = ""
        let host = Show(() -> {
            let field = TextEntry{ AutoFocus: true, Width: 200, FontFamily: "Test", OnChange: value -> log += "$value " }
            change(field)
            return field
        })
        host.RenderFrame()
        act(host)
        host.RenderFrame()
        return Join(log.TrimEnd(), "=", host.Input.Editor!!.Text, host.Input.Editor!!.SelectionStart, host.Input.Editor!!.SelectionEnd)
    }

    // An editor after some commands: its text and selection.
    private func Edit(text string, act Action[TextEditorController], change Action[TextEditor]? = nil) string {
        let editor = TextEditorController(text)
        let host = Show(() -> {
            let view = TextEditor(editor){ AutoFocus = true, Width = 300, Height = 200, FontFamily = "Test", FontSize = 20 }
            change?.Invoke(view)
            return view
        })
        host.RenderFrame()
        act(editor)
        host.RenderFrame()
        return Join(editor.Document.GetText().Replace("\n", "/").Replace("\t", ">"), editor.Selection.Anchor.Offset, editor.Selection.Active.Offset)
    }

    private func Do(editor TextEditorController, commands ...TextCommandKind) {
        for command in commands { editor.Execute(TextCommand(command)) }
    }

    let Cases [](string, Func[string]) = [](string, Func[string]){
        ("text-size", () -> Join(Size(() -> Make("word")), Size(() -> Make("")), Size(() -> Make("one\ntwo")), Size(() -> Make("word", t -> t.FontSize = 40)))),
        ("text-line-height", () -> Join(Size(() -> Make("a", t -> t.LineHeight = 2)), Size(() -> Make("a\nb", t -> t.LineHeight = 1)))),
        ("text-spacing", () -> Join(Size(() -> Make("abcd", t -> t.LetterSpacing = 5)), Size(() -> Make("abcd")))),
        ("text-wraps", () -> Join(Size(() -> Make("one two three four")), Size(() -> Make("one two three four"), 80), Size(() -> Make("one two three four", t -> t.TextWrap = TextWrap.NoWrap), 80).Split('x')[1])),
        ("text-long-word", () -> Size(() -> Make("abcdefghijklmnopqrstuvwxyz"), 80)),
        ("text-line-limit", () -> Join(Size(() -> Make("one two three four", t -> t.TextMaxLines = 2), 80), Size(() -> Make("one two three four", t -> {
            t.TextMaxLines = 1
            t.TextTrimming = TextTrimming.Ellipsis
        }), 80))),
        ("text-same-width-as-measured", () -> {
            let box = ElementHandle{}
            Show(() -> Container{ AlignItems: AlignItems.Start, Make("Measured text", t -> t.Handle = box) })
            return Join(Text.Measure("Measured text", Test).Width == box.BorderBox.Width, N(Text.Measure("one two three", Test, 60).Height / Text.Measure("one", Test).Height))
        }),
        ("text-align", () -> string.Join(" ", []TextAlign{ TextAlign.Left, TextAlign.Center, TextAlign.Right, TextAlign.Start, TextAlign.End }.Select(align -> {
            let box = ElementHandle{}
            Show(() -> Make("ab", t -> {
                t.Handle = box
                t.Width = 200
                t.TextAlign = align
            }))
            return N(Math.Round(box.GetTextRangeRects(TextRange(0, 2))[0].X))
        }))),
        ("text-transform", () -> {
            let width = (text string, change TextTransform) -> Size(() -> Make(text, t -> t.TextTransform = change))
            return Join(width("abc", TextTransform.Uppercase) == width("ABC", TextTransform.None), width("ABC", TextTransform.Lowercase) == width("abc", TextTransform.None), width("abc", TextTransform.None) == width("ABC", TextTransform.None))
        }),
        ("text-weight-and-spans", () -> {
            let plain = Size(() -> Make("wide"))
            return Join(Size(() -> Make("wide", t -> t.FontWeight = 900)) != plain, Size(() -> Text("wi", TextSpan("de", Style{ FontWeight: 900 })){ FontFamily = "Test", FontSize = 20 }) != plain,
                Size(() -> Text("wi", TextSpan("de")){ FontFamily = "Test", FontSize = 20 }) == plain)
        }),
        ("text-positions", () -> {
            let box = ElementHandle{}
            Show(() -> Container{ Padding: 10, AlignItems: AlignItems.Start, Make("one two", t -> t.Handle = box) })
            let start = box.GetTextCaretRect(0)!!
            let end = box.GetTextCaretRect(7)!!
            return Join(N(start.X), N(box.GetTextCaretRect(0, TextCoordinateSpace.Element)!!.X), Math.Abs(end.X - box.RawBorderBox.Right) < 1, box.GetTextPositionAt(Point(start.X, 15))!!.Offset, box.GetTextPositionAt(Point(390, 15))!!.Offset, box.GetTextRangeRects(TextRange(0, 7)).Count)
        }),
        ("text-rects-over-lines", () -> {
            let box = ElementHandle{}
            Show(() -> Container{ Width: 80, Make("one two three four", t -> t.Handle = box) })
            return "${box.GetTextRangeRects(TextRange(0, 18)).Count}"
        }),
        ("text-color-and-decoration", () -> {
            let ink = (change Action[Text]) -> {
                let picture = Show(() -> Container{ Width: 100, Height: 40, BackgroundColor: Color.White, Make("lllll", change) }).Capture()
                var dark = 0
                for var i = 0; i < picture.Pixels.Length; i += 4 { if picture.Pixels[i] < 128 { dark++ } }
                return "$dark"
            }
            let plain = int32.Parse(ink(t -> t.Color = Color.Black))
            return Join(plain > 0, int32.Parse(ink(t -> {
                t.Color = Color.Black
                t.TextDecoration = TextDecoration.Underline
            })) > plain, int32.Parse(ink(t -> t.Color = Color.White)), int32.Parse(ink(t -> {
                t.Color = Color.White
                t.TextShadow = TextShadow(2, 2, 0, Color.Black)
            })) > 0,
                int32.Parse(ink(t -> {
                    t.Color = Color.White
                    t.TextStrokeColor = Color.Black
                    t.TextStrokeWidth = 2
                })) > 0)
        }),
        ("text-span-background", () -> {
            let picture = Show(() -> Container{ Width: 200, Height: 60, BackgroundColor: Color.White, Text(TextSpan("  ", Style{ BackgroundColor: Color.Rgb(255, 0, 0) }), "  "){ FontFamily = "Test", FontSize = 40 } }).Capture()
            return Join(Pixel(picture, 4, 20), Pixel(picture, 150, 20))
        }),
        ("text-link", () -> {
            var clicks = 0
            let host = Show(() -> Text("go ", TextSpan("here", nil, () -> clicks++)){ FontFamily = "Test", FontSize = 40 })
            Click(host, 5, 20)
            let outside = clicks
            Click(host, 90, 20)
            Press(host, Key.Tab)
            Press(host, Key.Enter)
            return Join(outside, clicks, host.Find(AccessibilityRole.Link)!!.Name)
        }),
        ("text-from-right-to-left", () -> {
            let box = ElementHandle{}
            Show(() -> Make("אבג", t -> {
                t.Handle = box
                t.Width = 200
                t.Direction = Direction.RightToLeft
            }))
            return Join(box.GetTextCaretRect(0)!!.X > box.GetTextCaretRect(3)!!.X)
        }),
        ("text-with-emoji", () -> Edit("a👨‍👩‍👧b", editor -> Do(editor, TextCommandKind.MoveDocumentEnd, TextCommandKind.MoveLeft, TextCommandKind.DeleteBackward))),
        ("font-sources", () -> {
            let path = "../../../Goo.Tests/Assets/VendSans-VariableFont_wght.ttf"
            let font = FontSource.FromMemory("Other", File.ReadAllBytes(path), 700, true)
            let before = font.IsRegistered
            font.Register()
            let after = font.IsRegistered
            let info = Join(font.Family, font.Weight, font.Italic)
            font.Dispose()
            return Join(before, after, info, font.IsDisposed, Error(() -> FontSource.FromPath("None", "nothing.ttf")) != "None", Error(() -> FontSource.FromMemory("Bad", []uint8{ 1, 2, 3 }).Register()) != "None")
        }),
        ("field-types", () -> Field(_ -> { }, host -> host.TypeText("ab"))),
        ("field-controlled-value", () -> Field(field -> field.Value = "fixed", host -> host.TypeText("x"))),
        ("field-default-value", () -> Field(field -> field.DefaultValue = "start", host -> {
            Press(host, Key.End)
            host.TypeText("!")
        })),
        ("field-keys", () -> Field(field -> field.DefaultValue = "one two", host -> {
            Press(host, Key.End)
            Press(host, Key.Backspace)
            Press(host, Key.Left, KeyModifiers.Shift)
            Press(host, Key.Home)
            Press(host, Key.Delete)
            Press(host, Key.Right, KeyModifiers.Shift)
        })),
        ("field-undo", () -> Field(field -> field.DefaultValue = "a", host -> {
            Press(host, Key.End)
            host.TypeText("b")
            Press(host, Key.Z, KeyModifiers.Primary)
            Press(host, Key.Z, KeyModifiers.Primary | KeyModifiers.Shift)
        })),
        ("field-select-all", () -> Field(field -> field.DefaultValue = "abc", host -> {
            Press(host, Key.A, KeyModifiers.Primary)
            host.TypeText("z")
        })),
        ("field-read-only", () -> Field(field -> {
            field.DefaultValue = "abc"
            field.ReadOnly = true
        }, host -> {
            host.TypeText("z")
            Press(host, Key.Backspace)
        })),
        ("field-submit", () -> {
            var sent = ""
            return Field(field -> {
                field.DefaultValue = "abc"
                field.OnSubmit = value -> sent += value
            }, host -> Press(host, Key.Enter)) + " " + sent
        }),
        ("field-line-breaks", () -> Field(_ -> { }, host -> host.Window!!.Input.Execute(TextCommand(TextCommandKind.Paste, "a\nb\r\nc")))),
        ("field-password", () -> {
            let host = Show(() -> TextEntry{ AutoFocus: true, DefaultValue: "secret", Password: true, Width: 200 })
            host.RenderFrame()
            let node = host.Find(AccessibilityRole.TextInput)!!
            return Join(node.Value, node.IsPassword, host.Input.Editor!!.IsPassword, host.Window!!.Input.Execute(TextCommand(TextCommandKind.Copy)))
        }),
        ("field-escape", () -> {
            var keys = ""
            let host = Show(() -> Container{ OnKeyDown: e -> {
                keys += "${e.Key}"
                return true
            }, TextEntry{ AutoFocus: true, DefaultValue: "a" } })
            host.RenderFrame()
            host.TypeText("b")
            Press(host, Key.Escape)
            return Join(keys, host.Input.Editor!!.Text)
        }),
        ("field-cancel-edit", () -> {
            var last = ""
            let host = Show(() -> TextEntry{ AutoFocus: true, DefaultValue: "a", OnChange: value -> last = value })
            host.RenderFrame()
            host.TypeText("b")
            let typed = last
            host.Window!!.Input.Execute(TextCommand(TextCommandKind.CancelEdit))
            host.RenderFrame()
            return Join(typed, last, host.Input.Editor == nil)
        }),
        ("field-composition", () -> Field(field -> field.DefaultValue = "x", host -> {
            Press(host, Key.End)
            host.Input.SetComposition("ka", 2, 0)
            host.RenderFrame()
            host.Input.CommitText("か")
        })),
        ("field-double-click", () -> Field(field -> field.DefaultValue = "one two", host -> {
            Click(host, 5, 8)
            Click(host, 5, 8)
        })),
        ("field-placeholder", () -> {
            let make = (value string) -> Container(TextEntry{ DefaultValue: value, Placeholder: "████", PlaceholderColor: Color.Rgb(255, 0, 0), Color: Color.Rgb(0, 0, 255), FontFamily: "Test", FontSize: 40, Width: 200 })
            let redsWith = (value string) -> {
                let picture = Show(() -> Container{ Width: 300, Height: 100, BackgroundColor: Color.White, make(value) }).Capture()
                var reds = 0
                for var i = 0; i < picture.Pixels.Length; i += 4 { if picture.Pixels[i] > 200 && picture.Pixels[i + 1] < 50 { reds++ } }
                return reds
            }
            return Join(redsWith("") > 0, redsWith("x") > 0)
        }),
        ("field-options", () -> {
            let host = Show(() -> TextEntry{ AutoFocus: true, InputOptions: TextInputOptions(InputPurpose.Email, EnterAction.Send, []string{ "email" }) })
            host.RenderFrame()
            let options = host.Input.Editor!!.InputOptions!!
            return Join(options.Purpose, options.EnterAction, options.AutofillHints[0])
        }),
        ("editor-moves", () -> string.Join(" | ", []TextCommandKind{
            TextCommandKind.MoveLeft, TextCommandKind.MoveRight, TextCommandKind.MoveUp, TextCommandKind.MoveDown, TextCommandKind.MoveWordLeft, TextCommandKind.MoveWordRight, TextCommandKind.MoveLineStart, TextCommandKind.MoveLineEnd, TextCommandKind.MoveDocumentStart, TextCommandKind.MoveDocumentEnd
        }.Select(move -> Edit("one two\nabc def\nxyz uvw", editor -> {
            editor.Selection = TextSelection(12, 12)
            Do(editor, move)
        }).Split(' ')[^1]))),
        ("editor-extends-the-selection", () -> Edit("one two", editor -> {
            editor.Execute(TextCommand(TextCommandKind.MoveWordRight, extendSelection: true))
        })),
        ("editor-deletes", () -> string.Join(" | ", []TextCommandKind{ TextCommandKind.DeleteBackward, TextCommandKind.DeleteForward, TextCommandKind.DeleteWordBackward, TextCommandKind.DeleteWordForward }.Select(delete -> Edit("one two six", editor -> {
            editor.Selection = TextSelection(5, 5)
            Do(editor, delete)
        })))),
        ("editor-selects", () -> string.Join(" | ", []TextCommandKind{ TextCommandKind.SelectAll, TextCommandKind.SelectWord, TextCommandKind.SelectLine }.Select(command -> Edit("one two\nabc", editor -> {
            editor.Selection = TextSelection(5, 5)
            Do(editor, command)
        })))),
        ("editor-undo-and-redo", () -> Edit("a", editor -> {
            Do(editor, TextCommandKind.MoveDocumentEnd)
            editor.Execute(TextCommand.Insert("b"))
            editor.BreakUndoGroup()
            editor.Execute(TextCommand.Insert("c"))
            Do(editor, TextCommandKind.Undo, TextCommandKind.Undo, TextCommandKind.Redo)
        })),
        ("editor-indents", () -> Join(
            Edit("a\nb", editor -> {
                editor.Selection = TextSelection(0, 3)
                Do(editor, TextCommandKind.Indent)
            }),
            Edit("a", editor -> {
                editor.UseTabs = false
                editor.IndentWidth = 2
                Do(editor, TextCommandKind.InsertTab)
            }),
            Edit("\t\ta", editor -> {
                editor.Selection = TextSelection(3, 3)
                Do(editor, TextCommandKind.Outdent)
            }))),
        ("editor-overwrites", () -> Edit("abc", editor -> {
            Do(editor, TextCommandKind.ToggleOverwrite)
            editor.Execute(TextCommand.Insert("x"))
        })),
        ("editor-read-only", () -> Edit("abc", editor -> {
            editor.Execute(TextCommand.Insert("x"))
            Do(editor, TextCommandKind.Undo, TextCommandKind.Cut)
        }, view -> view.ReadOnly = true)),
        ("editor-command-is-taken", () -> {
            var taken = false
            let result = Edit("abc", editor -> taken = editor.Execute(TextCommand.Insert("x")), view -> view.OnCommand = command -> command.Kind == TextCommandKind.Insert)
            return Join(result, taken)
        }),
        ("editor-without-a-window", () -> {
            let editor = TextEditorController("abc")
            return Join(editor.IsFocused, editor.Execute(TextCommand.Insert("x")), editor.Document.GetText(), editor.Execute(TextCommand(TextCommandKind.Copy)), editor.Execute(TextCommand(TextCommandKind.Cut)), editor.Document.GetText())
        }),
        ("editor-reports-changes", () -> {
            var log = ""
            Edit("abc", editor -> editor.Execute(TextCommand.Insert("xy")), view -> view.OnChange = change -> log = Join(change.Changes[0].Range.Start, change.Changes[0].Range.Length, change.Changes[0].InsertedText, change.AfterVersion - change.BeforeVersion))
            return log
        }),
        ("editor-types-and-splits-lines", () -> {
            let editor = TextEditorController()
            let host = Show(() -> TextEditor(editor){ AutoFocus = true, Width = 200, Height = 100 })
            host.RenderFrame()
            host.TypeText("ab")
            Press(host, Key.Enter)
            host.TypeText("c")
            Press(host, Key.Tab)
            return editor.Document.GetText().Replace("\n", "/").Replace("\t", ">")
        }),
        ("editor-tab-leaves-a-form", () -> {
            let button = ElementHandle{}
            let host = Show(() -> Column(TextEditor(TextEditorController()){ AutoFocus = true, AcceptsTab = false, Height = 50 }, Button{ Handle: button }))
            host.RenderFrame()
            Press(host, Key.Tab)
            return "${button.IsFocused}"
        }),
        ("editor-scrolls-to-the-caret", () -> {
            let editor = TextEditorController(string.Join("\n", Enumerable.Range(0, 200)))
            let box = ElementHandle{}
            let host = Show(() -> TextEditor(editor){ Handle = box, AutoFocus = true, Width = 200, Height = 100, FontFamily = "Test", FontSize = 20 })
            host.RenderFrame()
            editor.Execute(TextCommand(TextCommandKind.MoveDocumentEnd))
            Frames(host, 60)
            return Join(box.IsAtEndY, box.ScrollOffset.Y > 1000)
        }),
        ("editor-line-heights", () -> {
            let height = (view Blob, box ElementHandle) -> {
                Show(() -> Container{ Width: 300, AlignItems: AlignItems.Start, view })
                return box.BorderBox.Height
            }
            let a = ElementHandle{}
            let b = ElementHandle{}
            let text = height(Make("one\ntwo", t -> {
                t.Handle = a
                t.LineHeight = 1.5
            }), a)
            Show(() -> TextEditor(TextEditorController("one\ntwo\nsix")){ Handle = b, Width = 300, Height = 300, FontFamily = "Test", FontSize = 20, LineHeight = 1.5 })
            return Join(N(text), N(b.GetTextCaretRect(4)!!.Y - b.GetTextCaretRect(0)!!.Y))
        }),
        ("editor-layers", () -> {
            let editor = TextEditorController("one two three")
            let layer = TextPresentationLayer(editor.Document)
            layer.SetStyle("bold", TextRange(4, 3), Style{ FontWeight: 900 })
            let host = Show(() -> TextEditor(editor){ Layers = []TextPresentationLayer{ layer }, AutoFocus = true, Width = 300, Height = 100 })
            host.RenderFrame()
            editor.Execute(TextCommand.Insert("new "))
            let moved = layer.GetStyles()[0].Range.Start
            return Join(moved, layer.RemoveStyle("bold"), layer.RemoveStyle("bold"), layer.GetStyles().Count)
        }),
        ("editor-hides-and-replaces", () -> {
            let editor = TextEditorController("one two three")
            let layer = TextPresentationLayer(editor.Document)
            let box = ElementHandle{}
            let host = Show(() -> TextEditor(editor){ Handle = box, Layers = []TextPresentationLayer{ layer }, Width = 300, Height = 100, FontFamily = "Test", FontSize = 20 })
            let end = () -> {
                Frames(host, 2)
                return box.GetTextCaretRect(13)!!.X
            }
            let plain = end()
            layer.SetHiddenRange("hide", TextRange(3, 4))
            let hidden = end()
            layer.Remove("hide")
            layer.SetReplacement("replace", TextRange(0, 3), "a much longer text")
            let replaced = end()
            layer.Clear()
            return Join(hidden < plain, replaced > plain, end() == plain, editor.Document.GetText())
        }),
        ("editor-shows-elements", () -> {
            let editor = TextEditorController("one two\nthree")
            let layer = TextPresentationLayer(editor.Document)
            let inline = ElementHandle{}
            let block = ElementHandle{}
            layer.SetInlineSlot("inline", TextRange(3, 1), Container{ Handle: inline, Width: 40, Height: 10 })
            layer.SetBlockSlot("block", TextRange(8, 5), Container{ Handle: block, Height: 50 })
            Show(() -> TextEditor(editor){ Layers = []TextPresentationLayer{ layer }, Width = 300, Height = 200, FontFamily = "Test", FontSize = 20 }).RenderFrame()
            return Join(N(inline.BorderBox.Width), N(inline.BorderBox.Height), N(block.BorderBox.Height), block.BorderBox.Y > inline.BorderBox.Y)
        }),
        ("editor-password-purpose", () -> Error(() -> Show(() -> TextEditor(TextEditorController()){ InputOptions = TextInputOptions(InputPurpose.Password) }))),
        ("field-text-input-client", () -> Error(() -> Show(() -> TextEntry{ Ime: TextIme(_ -> { }) }))),
        ("document-edits", () -> {
            let document = TextDocument("one\ntwo")
            var versions = ""
            document.Changed += change -> versions += "${change.AfterVersion}"
            document.Apply(TextChange(TextRange(3, 1), " "))
            document.ApplyTransaction([]TextChange{ TextChange(TextRange(0, 3), "1"), TextChange(TextRange(4, 3), "2") })
            let text = document.GetText()
            document.Undo()
            return Join(text, "|", document.GetText(), document.CanUndo, document.CanRedo, versions.Length, document.Length, Error(() -> document.Apply(TextChange(TextRange(50, 1), ""))))
        }),
        ("document-lines", () -> {
            let document = TextDocument("one\r\ntwo\n\nfour")
            return Join(document.LineCount, document.GetLineText(1), document.GetLineRange(1).Start, document.GetLineIndex(6), document.GetLineText(2).Length, document.GetText(TextRange(0, 3)))
        }),
        ("document-snapshot", () -> {
            let document = TextDocument("abc")
            let old = document.Snapshot()
            document.Apply(TextChange(TextRange(0, 1), "x"))
            return Join(old.GetText(), document.Snapshot().GetText(), old.Version < document.Version, old.LineCount, old.Length)
        }),
        ("document-undo-group", () -> {
            let document = TextDocument{}
            {
                using let _ = document.UndoGroup()
                for i in 0 ... 3 { document.Apply(TextChange(TextRange(i, 0), "$i")) }
            }
            document.BreakUndoGroup()
            document.Apply(TextChange(TextRange(3, 0), "z"))
            document.Undo()
            let one = document.GetText()
            document.Undo()
            return Join(one, "|", document.GetText(), document.Redo(), document.GetText())
        }),
        ("rich-text-copy", () -> {
            let fragment = RichTextFragment("one two", []TextStyleRange{ TextStyleRange(4, 3, Style{ FontWeight: 700 }, "bold") })
            let data = RichTextCodec.Write(fragment)
            let read = data.Representations.Select(r -> RichTextCodec.TryRead(r.ContentType, r.Bytes)).First(r -> r != nil && r.Styles.Count > 0)!!
            let bold = read.Styles.Single(s -> s.Style.FontWeight == 700).Range
            return Join(read.Text, bold.Start, bold.Length, RichTextCodec.TryRead("text/html", []uint8{ 255 })?.Styles.Count ?? -1, RichTextFragment.Empty.Text.Length)
        }),
        ("rich-text-paste", () -> {
            let editor = TextEditorController("one ")
            let layer = TextPresentationLayer(editor.Document)
            Show(() -> TextEditor(editor){ RichTextLayer = layer, Layers = []TextPresentationLayer{ layer }, Width = 200, Height = 100 })
            editor.Selection = TextSelection(4, 4)
            let done = editor.ReplaceSelection(layer, "two", []TextStyleRange{ TextStyleRange(0, 3, Style{ FontWeight: 700 }) })
            return Join(done, editor.Document.GetText(), layer.GetStyles()[0].Range.Start, editor.Selection.Active.Offset)
        })
    }
}
