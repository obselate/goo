package GooCases

import Goo
import System
import System.Linq

// Each case opens its page and returns the work to measure.
shared class Performance {
    private let Red Color = Color.Rgb(255, 0, 0)
    private let Blue Color = Color.Rgb(0, 0, 255)

    // Boxes that a page builds again for each step.
    private func Rows(count int32, row Func[int32, int32, Blob]) Action {
        var step = 0
        let page = Page(() -> Column(){ ...Enumerable.Range(0, count).Select(i -> row(i, step)) })
        let host = Show(page)
        return () -> {
            step++
            page.Redraw()
            host.RenderFrame()
        }
    }

    // An editor that gets one character for each step.
    private func Editor(lines int32) Action {
        let editor = TextEditorController(string.Concat(Enumerable.Repeat("a line of text\n", lines)))
        let host = Show(() -> TextEditor(editor){ AutoFocus = true, Width = 400, Height = 300, FontFamily = "Test" })
        host.RenderFrame()
        return () -> host.TypeText("a")
    }

    // A page of 200 by 200 units that is drawn again for each step.
    private func Draw(build Func[int32, Blob]) Action {
        var step = 0
        let page = Page(() -> Container{ Width: 200, Height: 200, BackgroundColor: Color.White, build(step) })
        let host = Show(page, 200, 200)
        return () -> {
            step++
            page.Redraw()
            host.Capture()
        }
    }

    private func Wrap(words int32) Action {
        let text = string.Concat(Enumerable.Repeat("some words ", words / 2))
        let host = Show(() -> Text(text){ FontFamily = "Test" })
        var wide = false
        return () -> {
            wide = !wide
            host.Resize(wide ? 500 : 400, 300, wide ? 500 : 400, 300)
            host.RenderFrame()
        }
    }

    let Cases [](string, Func[Action]) = [](string, Func[Action]){
        ("idle-frame", () -> {
            let host = Show(() -> Column(){ ...Enumerable.Range(0, 100).Select(i -> Text("$i")) })
            return host.RenderFrame
        }),
        ("click", () -> {
            var count = 0
            let host = Show(() -> Column(Text("$count"), Button(() -> count++){ Width = 50, Height = 50 }))
            return () -> host.Click(AccessibilityRole.Button)
        }),
        ("open-and-close", () -> () -> {
            Show(() -> Column(){ ...Enumerable.Range(0, 100).Select(i -> Button(Text("$i"))) })
            CloseAll()
        }),
        ("rebuild-the-same-rows", () -> Rows(500, (i, _) -> Container{ Height: 10, BackgroundColor: Red })),
        ("rebuild-rows-with-a-hover-style", () -> {
            let hover = Style{ BackgroundColor: Blue }
            return Rows(500, (i, _) -> Container{ Height: 10, BackgroundColor: Red, HoverStyle: hover })
        }),
        ("change-a-color", () -> Rows(500, (i, step) -> Container{ Height: 10, BackgroundColor: step % 2 == 0 ? Red : Blue })),
        ("change-a-color-beside-a-font-size", () -> Rows(500, (i, step) -> Container{ Height: 10, FontSize: 14, BackgroundColor: step % 2 == 0 ? Red : Blue })),
        ("change-a-text", () -> Rows(100, (i, step) -> Text("$i ${step % 10}"){ FontFamily = "Test" })),
        ("change-a-size", () -> Rows(500, (i, step) -> Container{ Height: step % 2 == 0 ? 10 : 11 })),
        ("move-rows", () -> Rows(500, (i, step) -> Container{ Key: "${(i + step) % 500}", Height: 10 })),
        ("add-and-remove-rows", () -> Rows(500, (i, step) -> Container{ Key: i < 10 ? "$step-$i" : "$i", Height: 10 })),
        ("change-one-of-500-cells", () -> {
            let states = Enumerable.Range(0, 500).Select(_ -> State[int32](0)).ToArray()
            let host = Show(() -> Column(){ ...states.Select(state -> Cell.Scope(() -> Container{ Height: 10, BackgroundColor: state.Value % 2 == 0 ? Red : Blue })) })
            return () -> {
                states[250].Value++
                host.RenderFrame()
            }
        }),
        ("scroll-a-list", () -> {
            let list = ElementHandle{}
            let host = Show(() -> Virtual(100_000, 20, i -> Text("$i"){ FontFamily = "Test" }){ Handle = list, Flex = 1 })
            var top = 0
            return () -> {
                list.JumpTo(y: top = (top + 60) % 1_000_000)
                host.RenderFrame()
            }
        }),
        ("resize-a-grid", () -> {
            let host = Show(() -> Container{ Flex: 1, Layout: Grid.AutoFill(50), ...Enumerable.Range(0, 500).Select(_ -> Container{ Height: 10 }) })
            var wide = false
            return () -> {
                wide = !wide
                host.Resize(wide ? 500 : 400, 300, wide ? 500 : 400, 300)
                host.RenderFrame()
            }
        }),
        ("resize-a-flex-page", () -> {
            let host = Show(() -> Column(){ ...Enumerable.Range(0, 100).Select(_ -> Row{ Height: 10, Container{ Width: 50 }, Container{ Flex: 1 }, Container{ Flex: 2 } }) })
            var wide = false
            return () -> {
                wide = !wide
                host.Resize(wide ? 500 : 400, 300, wide ? 500 : 400, 300)
                host.RenderFrame()
            }
        }),
        ("wrap-a-paragraph", () -> Wrap(500)),
        ("wrap-a-long-paragraph", () -> Wrap(10_000)),
        ("type-in-a-field", () -> {
            let host = Show(() -> TextEntry{ AutoFocus: true, FontFamily: "Test" })
            host.RenderFrame()
            return () -> {
                host.TypeText("a")
                Press(host, Key.Backspace)
            }
        }),
        ("type-in-an-editor", () -> Editor(100)),
        ("type-in-a-long-editor", () -> Editor(50_000)),
        ("wrap-an-editor-with-colors", () -> {
            let editor = TextEditorController(string.Concat(Enumerable.Repeat("some words ", 200)))
            let layer = TextPresentationLayer(editor.Document)
            for i in 0 ... 50 { layer.SetStyle("$i", TextRange(i * 40, 4), Style{ Color: Red }) }
            let host = Show(() -> TextEditor(editor){ Layers = []TextPresentationLayer{ layer }, TextWrap = TextWrap.Wrap, Flex = 1, FontFamily = "Test" })
            var wide = false
            return () -> {
                wide = !wide
                host.Resize(wide ? 500 : 400, 300, wide ? 500 : 400, 300)
                host.RenderFrame()
            }
        }),
        ("move-the-pointer", () -> {
            let hover = Style{ BackgroundColor: Red }
            let host = Show(() -> Column(){ ...Enumerable.Range(0, 30).Select(_ -> Button{ Height: 10, HoverStyle: hover }) })
            var y = 0
            return () -> Move(host, 10, (y = (y + 10) % 300))
        }),
        ("animate-a-box", () -> {
            var turn = default(Anim[float64])
            let page = Page(() -> Container{ Width: 50, Height: 50, Animated: AnimatedStyle{ Rotate: turn } })
            turn = page.Move(0.0)
            let host = Show(page)
            var angle = 0
            return () -> {
                turn.Snap(angle++ % 360)
                host.RenderFrame()
            }
        }),
        ("change-the-theme", () -> {
            let light = Theme{ Button: Style{ BackgroundColor: Red } }
            let dark = Theme{ Button: Style{ BackgroundColor: Blue } }
            let host = Show(() -> Column(){ ...Enumerable.Range(0, 200).Select(_ -> Button{ Height: 10 }) })
            var step = 0
            return () -> {
                host.Window!!.Theme = step++ % 2 == 0 ? light : dark
                host.RenderFrame()
            }
        }),
        ("read-the-page-aloud", () -> {
            var step = 0
            let page = Page(() -> Column(){ ...Enumerable.Range(0, 100).Select(i -> Button(Text("$i $step"))) })
            let host = Show(page)
            return () -> {
                step++
                page.Redraw()
                host.RenderFrame()
                host.Find(AccessibilityRole.Button, "99 $step")
            }
        }),
        ("draw-boxes", () -> Draw(step -> Container(){ ...Enumerable.Range(0, 50).Select(i -> Container{ Width: 100, Height: 4, BorderRadius: 2, BackgroundColor: step % 2 == 0 ? Red : Blue }) })),
        ("draw-text", () -> Draw(step -> Text("${step % 10} some words on a few lines of text that wraps"){ FontFamily = "Test", FontSize = 20 })),
        ("draw-circles", () -> Draw(step -> Shape((p, _) -> {
            p.Stroke = Stroke(Red, 6)
            p.Circle(100, 100, 80 + step % 2)
        }){ Width = 200, Height = 200 })),
        ("draw-arcs", () -> Draw(step -> Shape((p, _) -> {
            p.Stroke = Stroke(Red, 6)
            p.Arc(Point(100, 100), 80 + step % 2, 0, 270)
        }){ Width = 200, Height = 200 })),
        ("draw-shadows-that-change-color", () -> Draw(step -> Container(){ ...Enumerable.Range(0, 20).Select(i -> Container{ Position: PositionType.Absolute, Left: i * 8, Top: i * 8, Width: 20, Height: 20, BoxShadow: BoxShadow(0, 0, 8, Color.Rgb(step % 255, 0, 0)) }) })),
        ("draw-pictures", () -> {
            let picture = Fill(Red, 64, 64)
            return Draw(step -> Image(picture){ Width = 150 + step % 2, Height = 150 })
        }),
        ("parse-colors-and-lengths", () -> () -> {
            Color.Parse("#336699")
            Color.TryParse("hsl(120, 50%, 50%)", out _)
            Length.Parse("1.5rem")
            Length.TryParse("wide", out _)
        }),
        ("parse-a-path", () -> {
            let text = "M0 0" + string.Concat(Enumerable.Range(0, 100).Select(i -> " C$i 1 2 $i 5 6"))
            return () -> VectorPath.Parse(text)
        }),
        ("parse-an-svg", () -> {
            let text = "<svg viewBox=\"0 0 100 100\">" + string.Concat(Enumerable.Range(0, 100).Select(i -> "<rect x=\"$i\" width=\"5\" height=\"5\" fill=\"red\"/>")) + "</svg>"
            return () -> SvgSource.Parse(text)
        }),
        ("decode-a-picture", () -> {
            let bytes = Fill(Red, 128, 128).EncodePng()
            return () -> ImageSource.FromBytes(bytes).Dispose()
        }),
        ("edit-a-document", () -> {
            let document = TextDocument(string.Concat(Enumerable.Repeat("line\n", 1000)))
            return () -> {
                document.Apply(TextChange(TextRange(2500, 0), "a"))
                document.Undo()
            }
        }),
        ("many-layouts-of-one-text", () -> {
            var width = 0
            return () -> Text.Measure("some words that wrap over a few lines", nil, 100 + width++ % 50)
        })
    }
}
