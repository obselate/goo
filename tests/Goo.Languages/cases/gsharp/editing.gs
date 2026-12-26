package GooCases

import Goo
import Goo.Embedding
import System
import System.Collections.Generic
import System.Linq
import System.Text
import System.Threading

// Text selection, composition, commands and drags in more depth.
shared class Editing {
    private let Red Color = Color.Rgb(255, 0, 0)

    private func Edit(text string, change Action[TextEditor]? = nil) (HeadlessWindowHost, TextEditorController) {
        let editor = TextEditorController(text)
        let host = Show(() -> {
            let view = TextEditor(editor){ AutoFocus = true, Width = 300, Height = 200, FontFamily = "Test", FontSize = 20 }
            change?.Invoke(view)
            return view
        })
        host.RenderFrame()
        return (host, editor)
    }

    private func Status(editor TextEditorController) string -> "${editor.Document.GetText().Replace("\n", "|")}[${editor.Selection.Anchor.Offset}-${editor.Selection.Active.Offset}]"

    private func Status(host HeadlessWindowHost) string -> if let now = host.Input.Editor { "${now.Text}[${now.SelectionStart}-${now.SelectionEnd}]" } else { "none" }

    private func Composed(host HeadlessWindowHost) string {
        if let now = host.Input.Editor {
            if now.CompositionStart >= 0 { return now.Text[now.CompositionStart..now.CompositionEnd] }
        }
        return "none"
    }

    // The text that a mouse selects between two places, copied to the clipboard of the test window.
    private func Copied(build Func[Blob], act Action[HeadlessWindowHost]) string {
        let host = Show(() -> Container{ AlignItems: AlignItems.Start, build() })
        host.RenderFrame()
        act(host)
        let text = host.Window!!.Input.SelectedText
        return text.Length > 0 ? text.Replace("\n", "|") : "nothing"
    }

    private func Words(text string = "one two three", box ElementHandle? = nil) Text -> Text(text){ Selectable = true, Handle = box, FontFamily = "Test", FontSize = 20 }

    let Cases [](string, Func[string]) = [](string, Func[string]){
        ("composition-in-an-editor", () -> {
            let (host, editor) = Edit("abcdef")
            editor.Selection = TextSelection(1, 3)
            host.Input.SetComposition("xyz", 1, 1)
            host.RenderFrame()
            let first = Join(Status(editor), editor.Composition?.Text, Composed(host))
            host.Input.SetComposition("w", 1, 0)
            host.Input.FinishComposition()
            host.RenderFrame()
            let done = Join(Status(editor), editor.Composition == nil)
            Press(host, Key.Z, KeyModifiers.Primary)
            return Join(first, done, Status(editor))
        }),
        ("composition-is-canceled", () -> {
            let (host, editor) = Edit("abc")
            host.Input.SetComposition("x", 1, 0)
            let asked = host.Input.CancelComposition()
            host.RenderFrame()
            return Join(asked, Status(editor), host.Input.CancelComposition(), host.Input.FinishComposition(), editor.Document.CanUndo)
        }),
        ("composition-of-existing-text", () -> {
            let (host, editor) = Edit("hello world")
            let set = host.Input.SetCompositionRange(6, 11)
            let text = editor.Composition?.Text
            host.Input.SetComposition("there", 5, 0)
            host.Input.CommitText("there!")
            host.RenderFrame()
            return Join(set, text, Status(editor), host.Input.SetCompositionRange(5, 99), host.Input.SetCompositionRange(3, 1))
        }),
        ("composition-and-nearby-text", () -> {
            let (host, editor) = Edit("abcdef")
            editor.Selection = TextSelection(3, 3)
            host.Input.SetComposition("xy", 2, 0)
            let asked = host.Input.DeleteSurroundingText(1, 2)
            host.RenderFrame()
            let during = Join(asked, Status(editor), editor.Composition?.Text)
            host.Input.CommitText("z")
            host.RenderFrame()
            return Join(during, Status(editor))
        }),
        ("composition-in-a-field", () -> {
            var log = ""
            let host = Show(() -> TextEntry{ AutoFocus: true, DefaultValue: "abcdef", OnChange: value -> log += value + "," })
            host.RenderFrame()
            let set = host.Input.SetCompositionRange(1, 3)
            let during = Composed(host)
            host.Input.SetComposition("X", 1, 0)
            host.Input.DeleteSurroundingText(1, 1)
            host.Input.FinishComposition()
            host.RenderFrame()
            let done = Status(host)
            host.Input.SetComposition("q", 1, 0)
            host.Input.CancelComposition()
            host.RenderFrame()
            return Join(set, during, done, Status(host), log)
        }),
        ("composition-in-a-field-with-a-fixed-value", () -> {
            let host = Show(() -> TextEntry("abc", _ -> { }){ AutoFocus = true })
            host.RenderFrame()
            host.Input.SetComposition("x", 1, 0)
            host.RenderFrame()
            let during = Status(host)
            host.Input.CommitText("x")
            Frames(host, 2)
            return Join(during, Status(host))
        }),
        ("composition-in-read-only-text", () -> {
            let (host, editor) = Edit("abc", view -> view.ReadOnly = true)
            host.Input.CommitText("y")
            return Join(host.Input.SetComposition("x", 1, 0), host.Input.DeleteSurroundingText(1, 1), Status(editor))
        }),
        ("keys-while-composing", () -> {
            var log = ""
            let host = Show(() -> Container{ OnKeyDown: e -> {
                log += "${e.IsComposing}:${e.Is(Key.F5)} "
                return false
            }, TextEntry{ AutoFocus: true } })
            host.RenderFrame()
            Press(host, Key.F5)
            host.Input.SetComposition("x", 1, 0)
            host.RenderFrame()
            Press(host, Key.F5)
            return log
        }),
        ("focus-lost-while-composing", () -> {
            let other = ElementHandle{}
            var text = ""
            let host = Show(() -> Column(TextEntry{ AutoFocus: true, OnChange: value -> text = value }, Button{ Handle: other }))
            host.RenderFrame()
            host.Input.SetComposition("ab", 2, 0)
            host.RenderFrame()
            other.Focus()
            Frames(host, 2)
            return Join("[$text]", host.Input.Editor == nil, other.IsFocused)
        }),
        ("password-with-emoji", () -> {
            let picture = (value string) -> Convert.ToHexString(Show(() -> TextEntry{ Password: true, DefaultValue: value, Width: 300, FontFamily: "Test" }).Capture().Pixels)
            let end = (value string) -> {
                let host = Show(() -> TextEntry{ AutoFocus: true, Password: true, DefaultValue: value, Width: 300, FontFamily: "Test" })
                Press(host, Key.End)
                return host.Input.Editor!!.CaretArea.X
            }
            return Join(picture("a👍🏽b") == picture("abc"), picture("abcd") == picture("abc"), end("a👍🏽b") == end("abc"))
        }),
        ("select-with-the-mouse", () -> Copied(() -> Words(), host -> {
            Down(host, 1, 10)
            Move(host, 200, 10)
            Up(host, 200, 10)
        })),
        ("select-a-word-and-a-line", () -> {
            let clicks = (host HeadlessWindowHost, count int32) -> {
                for _ in 0 ... count {
                    Down(host, 50, 10)
                    Up(host, 50, 10)
                }
            }
            return Join(Copied(() -> Words("one twotwo three\nnext"), host -> clicks(host, 2)), Copied(() -> Words("one twotwo three\nnext"), host -> clicks(host, 3)), Copied(() -> Words("one twotwo three\nnext"), host -> {
                clicks(host, 1)
                Down(host, 50, 10)
                Move(host, 100, 10)
                Up(host, 100, 10)
            }))
        }),
        ("select-with-keys", () -> Copied(() -> Words(), host -> {
            Down(host, 1, 10)
            Move(host, 20, 10)
            Up(host, 20, 10)
            Press(host, Key.Right, KeyModifiers.Shift)
            Press(host, Key.End, KeyModifiers.Shift)
        })),
        ("select-with-shift-and-a-click", () -> Copied(() -> Words(), host -> {
            Down(host, 1, 10)
            Up(host, 1, 10)
            host.Input.PointerPress(1, PointerDevice.Mouse, 100, 10, PointerButton.Primary, KeyModifiers.Shift, 1)
            host.Input.PointerRelease(1, PointerDevice.Mouse, 100, 10, PointerButton.Primary, KeyModifiers.Shift, 0)
            host.RenderFrame()
        })),
        ("select-over-several-texts", () -> Copied(() -> Column(Words("first"), Container(Words("second")), Words("third")), host -> {
            Down(host, 15, 5)
            Move(host, 25, 60)
            Up(host, 25, 60)
        })),
        ("select-and-scroll", () -> {
            let area = ElementHandle{}
            let host = Show(() -> Container{ Handle: area, Height: 100, Overflow: Overflow.Scroll, ...Enumerable.Range(0, 40).Select(i -> Words("line $i")) })
            Down(host, 5, 10)
            Move(host, 30, 140)
            Frames(host, 60)
            Up(host, 30, 140)
            return Join(area.ScrollOffset.Y > 50, host.Window!!.Input.SelectedText.Contains("line 5"))
        }),
        ("select-in-a-turned-text", () -> Copied(() -> Container{ Margin: 100, Transform: Transform.Rotation(90), Words() }, host -> {
            for var y = 60; y < 260; y += 20 { if y == 60 { Down(host, 160, y) } else { Move(host, 160, y) } }
            Up(host, 160, 240)
        }) is "nothing" ? "nothing" : "some text"),
        ("words-in-an-editor-by-mouse", () -> {
            let (host, editor) = Edit("one twotwo three\nnext line")
            Down(host, 60, 10)
            Up(host, 60, 10)
            Down(host, 60, 10)
            let word = Status(editor)
            Move(host, 130, 10)
            Up(host, 130, 10)
            let more = Status(editor)
            Down(host, 20, 40)
            Up(host, 20, 40)
            Down(host, 20, 40)
            Up(host, 20, 40)
            Down(host, 20, 40)
            Up(host, 20, 40)
            return Join(word, more, Status(editor))
        }),
        ("position-in-a-field-and-an-editor", () -> {
            let field = ElementHandle{}
            let editor = ElementHandle{}
            Show(() -> Column(TextEntry{ Handle: field, DefaultValue: "one two", Width: 200, FontFamily: "Test", FontSize: 20 }, TextEditor(TextEditorController("one\ntwo")){ Handle = editor, Width = 200, Height = 100, FontFamily = "Test", FontSize = 20 })).RenderFrame()
            let rects = (box ElementHandle, length int32) -> "${box.GetTextRangeRects(TextRange(0, length)).Count}"
            let caret = editor.GetTextCaretRect(5)!!
            return Join(field.GetTextPositionAt(Point(2, 10), TextCoordinateSpace.Element)?.Offset, field.GetTextPositionAt(Point(190, 10), TextCoordinateSpace.Element)?.Offset, rects(field, 3), editor.GetTextPositionAt(Point(caret.X, caret.Y + 2))?.Offset, rects(editor, 6), rects(editor, 0),
                editor.GetTextCaretRect(99) == nil, field.GetTextRangeRects(TextRange(0, 99)).Count)
        }),
        ("text-of-both-directions", () -> {
            let box = ElementHandle{}
            let host = Show(() -> TextEntry{ Handle: box, AutoFocus: true, DefaultValue: "ab אבג cd", Width: 300, FontSize: 20 })
            Press(host, Key.Home)
            let visited = SortedSet[int32]{}
            for _ in 0 ... 15 {
                Press(host, Key.Right)
                visited.Add(host.Input.Editor!!.SelectionStart)
            }
            return Join(string.Join(",", visited), host.Input.Editor!!.SelectionStart, box.GetTextRangeRects(TextRange(1, 4)).Count)
        }),
        ("lines-that-break-at-numbers", () -> {
            let least = (text string) -> {
                let box = ElementHandle{}
                Show(() -> Container{ AlignItems: AlignItems.Start, Text(text){ Handle = box, Width = Length.MinContent, FontFamily = "Test", FontSize = 20 } })
                return box.BorderBox.Width
            }
            // The longest part that stays on one line.
            return string.Join(" ", [](string, string){ ("a 12.5% b", "12.5%"), ("$$1,000.50 x", "$$1,000.50"), ("i (MM) i", "(MM)"), ("MM-ii c", "MM-"), ("i “MM” i", "“MM”"), ("i M\u00a0M i", "M\u00a0M"), ("i 2024-12-26 i", "2024-12-26"), ("日本語", "日") }.Select(pair -> Math.Abs(least(pair.Item1) - least(pair.Item2)) <= 1))
        }),
        ("rich-text-that-is-cut", () -> {
            let cut = (text string, direction Direction) -> {
                let box = ElementHandle{}
                Show(() -> Text(TextSpan(text), TextSpan(" more words here")){ Handle = box, Width = 80, Direction = direction, TextWrap = TextWrap.NoWrap, TextTrimming = TextTrimming.Ellipsis, FontSize = 20 })
                return Box(box)
            }
            return Join(cut("some", Direction.LeftToRight).Split(',')[2], cut("אבג", Direction.RightToLeft).Split(',')[2])
        }),
        ("text-that-fades-out", () -> {
            let at = (trimming TextTrimming) -> {
                let host = Show(() -> Container{ BackgroundColor: Color.White, AlignItems: AlignItems.Start, Text("MMMMMMMMMMMMMMMM"){ Width = 100, TextWrap = TextWrap.NoWrap, TextTrimming = trimming, FontFamily = "Test", FontSize = 40, FontWeight = 900, Color = Color.Black } }, 200, 60)
                let picture = host.Capture()
                let dark = (from int32, to int32) -> {
                    var count = 0
                    for x in from ... to { for y in 0 ... 60 { if string.CompareOrdinal(Pixel(picture, x, y), "303030") < 0 { count++ } } }
                    return count
                }
                return Join(dark(0, 60) > 100, dark(92, 100) > 10, dark(101, 200))
            }
            return Join(at(TextTrimming.Fade), at(TextTrimming.None))
        }),
        ("placeholder-that-changes", () -> {
            let words = State[string]("first")
            let host = Show(() -> Column(TextEntry{ Placeholder: words.Value }, TextEditor(TextEditorController()){ Placeholder = words.Value, Height = 50 }))
            host.RenderFrame()
            let before = Convert.ToHexString(host.Capture().Pixels)
            words.Value = "second"
            Frames(host, 2)
            return Join(before != Convert.ToHexString(host.Capture().Pixels))
        }),
        ("editor-up-and-down", () -> {
            let (host, editor) = Edit("a long first line\nab\n\nanother long line")
            editor.Selection = TextSelection(9, 9)
            var log = ""
            for key in []Key{ Key.Down, Key.Down, Key.Down, Key.Down, Key.Up, Key.Up, Key.Up, Key.Up } {
                Press(host, key)
                log += "${editor.Selection.Active.Offset} "
            }
            return log
        }),
        ("editor-over-replaced-text", () -> {
            let editor = TextEditorController("one two three")
            let layer = TextPresentationLayer(editor.Document)
            let host = Show(() -> TextEditor(editor){ Layers = []TextPresentationLayer{ layer }, AutoFocus = true, Width = 300, Height = 100, FontFamily = "Test", FontSize = 20 })
            layer.SetReplacement("r", TextRange(4, 3), "2")
            Frames(host, 2)
            var log = ""
            Press(host, Key.Home, KeyModifiers.Primary)
            for _ in 0 ... 7 {
                Press(host, Key.Right)
                log += "${editor.Selection.Active.Offset} "
            }
            Press(host, Key.Left)
            Press(host, Key.Left)
            Press(host, Key.Left, KeyModifiers.Shift)
            return Join(log, Status(editor))
        }),
        ("layers-follow-the-edits", () -> {
            let document = TextDocument("one two three four")
            let layer = TextPresentationLayer(document)
            layer.SetStyle("one", TextRange(0, 3), Style{ FontWeight: 700 })
            layer.SetStyle("three", TextRange(8, 5), Style{ FontWeight: 700 })
            layer.SetStyle("four", TextRange(14, 4), Style{ FontWeight: 700 })
            layer.SetHiddenRange("hidden", TextRange(4, 3))
            let now = () -> string.Join(",", layer.GetStyles().Select(s -> "${s.Key}:${s.Range.Start}+${s.Range.Length}"))
            document.Apply(TextChange(TextRange(10, 1), "XY"))
            let cut = now()
            document.Apply(TextChange(TextRange(0, 8), ""))
            let gone = now()
            let hidden = layer.RemoveProjection("hidden")
            document.Undo()
            return Join(cut, gone, hidden, layer.GetStyles()[0].Range.Length, layer.GetStyles()[2].Range.Start, document.GetText())
        }),
        ("undo-gives-a-style-its-range-back", () -> {
            let document = TextDocument("one two three four")
            let layer = TextPresentationLayer(document)
            layer.SetStyle("three", TextRange(8, 5), Style{ FontWeight: 700 })
            document.Apply(TextChange(TextRange(10, 6), "XY"))
            document.Undo()
            let styled = layer.GetStyles()[0].Range
            return Join(document.GetText(), styled.Start, styled.Length)
        }),
        ("layers-that-overlap", () -> {
            let editor = TextEditorController("one two three")
            let a = TextPresentationLayer(editor.Document)
            let b = TextPresentationLayer(editor.Document)
            a.SetReplacement("a", TextRange(0, 5), "x")
            b.SetHiddenRange("b", TextRange(4, 3))
            return Join(Error(() -> a.SetHiddenRange("c", TextRange(3, 4))), Error(() -> Show(() -> TextEditor(editor){ Layers = []TextPresentationLayer{ a, b } })), Error(() -> a.SetStyle("s", TextRange(10, 9), Style{})), Error(() -> TextEditor(editor){ Layers = []TextPresentationLayer{ TextPresentationLayer(TextDocument{}) } }))
        }),
        ("editor-in-rich-text", () -> {
            let editor = TextEditorController("plain")
            let layer = TextPresentationLayer(editor.Document)
            let host = Windows.Open(() -> TextEditor(editor){ RichTextLayer = layer, Layers = []TextPresentationLayer{ layer }, AutoFocus = true, Width = 300, Height = 100 })
            host.Clip = RichTextCodec.Write(RichTextFragment("bold", []TextStyleRange{ TextStyleRange("k", TextRange(1, 2), Style{ FontWeight: 700 }) }))
            editor.Selection = TextSelection(5, 5)
            host.Window!!.Input.Execute(TextCommand.PasteFromClipboard())
            SpinWait.SpinUntil(() -> {
                host.Pump()
                return editor.Document.Length > 5
            }, 3000)
            let style = layer.GetStyles().Single(s -> s.Style.FontWeight == 700)
            editor.Selection = TextSelection(4, 8)
            editor.Execute(TextCommand(TextCommandKind.Copy))
            SpinWait.SpinUntil(() -> {
                host.Pump()
                return host.Clip!!.Representations.Any(r -> Encoding.UTF8.GetString(r.Bytes.Span).Contains("nbol"))
            }, 1000)
            let copied = host.Clip!!.Representations.Select(r -> RichTextCodec.TryRead(r.ContentType, r.Bytes)).First(r -> r != nil && r.Styles.Count > 0)!!
            editor.Execute(TextCommand(TextCommandKind.Cut))
            SpinWait.SpinUntil(() -> {
                host.Pump()
                return editor.Document.Length < 9
            }, 3000)
            return Join(style.Range.Start, style.Range.Length, copied.Text, copied.Styles.Count, Status(editor))
        }),
        ("drag-goes-on-after-escape", () -> Drag(host -> Press(host, Key.Escape))),
        ("drag-is-canceled-by-code", () -> Drag(host -> {
            host.Input.CancelDrag()
            host.RenderFrame()
        })),
        ("drag-over-nothing", () -> Drag(host -> {
            Move(host, 350, 250)
            Up(host, 350, 250)
        })),
        ("drag-with-keys-held", () -> {
            let log = List[string]{}
            let host = Show(() -> Row(
                Container{ Width: 100, Height: 100, DragSource: DragSource(_ -> DragData("item", DragEffect.Copy | DragEffect.Move), e -> log.Add("end:${e.Effect}")) },
                Container{ Width: 100, Height: 100, DropTarget: DropTarget(e -> e.Modifiers.HasFlag(KeyModifiers.Shift) ? DragEffect.Move : DragEffect.Copy) }))
            Down(host, 50, 50)
            Move(host, 80, 50)
            Move(host, 150, 50)
            host.Input.KeyPress(Key.ShiftLeft, KeyModifiers.Shift)
            host.RenderFrame()
            host.Input.PointerRelease(1, PointerDevice.Mouse, 150, 50, PointerButton.Primary, KeyModifiers.Shift, 0)
            host.RenderFrame()
            return string.Join(" ", log)
        }),
        ("drag-target-that-goes-away", () -> {
            let there = State[bool](true)
            let log = List[string]{}
            let host = Show(() -> Row(
                Container{ Width: 100, Height: 100, DragSource: DragSource(_ -> DragData("item", DragEffect.Copy), e -> log.Add("end:${e.Kind}")) },
                there.Value ? Container{ Width: 100, Height: 100, DropTarget: DropTarget(_ -> DragEffect.Copy, e -> {
                    if e.Kind != DragEventKind.Move { log.Add("${e.Kind}") }
                }) } : Container{}))
            Down(host, 50, 50)
            Move(host, 80, 50)
            Move(host, 150, 50)
            there.Value = false
            Frames(host, 2)
            Up(host, 150, 50)
            return string.Join(" ", log)
        }),
        ("fast-touch-keeps-scrolling", () -> {
            let area = ElementHandle{}
            let host = Show(() -> Container{ Handle: area, Height: 200, Overflow: Overflow.Scroll, Container{ Height: 5000, FlexShrink: 0 } })
            Down(host, 50, 180, PointerDevice.Touch)
            for var y = 160; y >= 40; y -= 20 { Move(host, 50, y, PointerDevice.Touch) }
            let held = area.ScrollOffset.Y
            Up(host, 50, 40, PointerDevice.Touch)
            Frames(host, 10)
            let moving = area.ScrollOffset.Y
            Down(host, 50, 100, PointerDevice.Touch)
            let stopped = area.ScrollOffset.Y
            Frames(host, 10)
            return Join(held > 50, moving >= held, area.ScrollOffset.Y == stopped)
        }),
        ("touch-past-the-start", () -> {
            let area = ElementHandle{}
            let host = Show(() -> Container{ Handle: area, Height: 200, Overflow: Overflow.Scroll, Container{ Height: 500, FlexShrink: 0 } })
            Down(host, 50, 20, PointerDevice.Touch)
            for var y = 40; y <= 180; y += 20 { Move(host, 50, y, PointerDevice.Touch) }
            let pulled = area.ScrollOffset.Y
            host.Capture()
            Up(host, 50, 180, PointerDevice.Touch)
            Frames(host, 120)
            return Join(N(pulled), N(area.ScrollOffset.Y), host.NextFrameDelay == nil)
        }),
        ("scrollbar-that-hides", () -> {
            let bar = Scrollbar{ ThumbColor: Red, Thickness: 20, HideDelay: TimeSpan.FromMilliseconds(100), FadeDuration: TimeSpan.FromMilliseconds(100) }
            let host = Show(() -> Container{ Width: 100, Height: 100, Overflow: Overflow.Scroll, Scrollbar: bar, Container{ Height: 500, FlexShrink: 0, BackgroundColor: Color.White } }, 100, 100)
            let seen = () -> {
                let picture = host.Capture()
                return Enumerable.Range(0, 100).Any(y -> Pixel(picture, 92, y) != "ffffff") ? "shown" : "hidden"
            }
            host.Input.PointerWheel(50, 50, 0, -1, KeyModifiers.None)
            host.RenderFrame()
            let log = seen()
            Wait(host, () -> host.NextFrameDelay == nil)
            return Join(log, seen())
        })
    }

    private func Drag(finish Action[HeadlessWindowHost]) string {
        let log = List[string]{}
        let host = Show(() -> Row(
            Container{ Width: 100, Height: 100, DragSource: DragSource(_ -> DragData("item", DragEffect.Copy), e -> log.Add("end:${e.Kind}:${e.Effect}")) },
            Container{ Width: 100, Height: 100, DropTarget: DropTarget(_ -> DragEffect.Copy, e -> {
                if e.Kind != DragEventKind.Move { log.Add("${e.Kind}") }
            }) }))
        Down(host, 50, 50)
        Move(host, 80, 50)
        Move(host, 150, 50)
        finish(host)
        Up(host, 150, 50)
        return string.Join(" ", log)
    }
}
