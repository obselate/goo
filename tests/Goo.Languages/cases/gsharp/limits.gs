package GooCases

import Goo
import System
import System.Linq

shared class Limits {
    let Cases [](string, Func[string]) = [](string, Func[string]){
        ("tree-of-200-levels", () -> {
            let box = ElementHandle{}
            return Boxes(() -> {
                var inner Blob = Container{ Handle: box, Width: 5, Height: 5 }
                for _ in 0 ... 200 { inner = Container(inner) }
                return inner
            }, box)
        }),
        ("cells-of-200-levels", () -> {
            let box = ElementHandle{}
            var build Func[Blob] = () -> Container{ Handle: box, Width: 5, Height: 5 }
            for _ in 0 ... 200 {
                let inner = build
                build = () -> Cell.Mount(() -> Page(inner))
            }
            return Boxes(build, box)
        }),
        ("line-of-2-million-characters", () -> {
            let box = ElementHandle{}
            Show(() -> Container{ Width: 100, Overflow: Overflow.Hidden, Text(String('a', 2_000_000)){ Handle = box, FontFamily = "Test", TextWrap = TextWrap.NoWrap } })
            return "${box.BorderBox.Height > 0}"
        }),
        ("grid-of-70000-children", () -> {
            let box = ElementHandle{}
            return Boxes(() -> Container{ Width: 400, Layout: Grid(GridTrack.Repeat(100, GridTrack.Fixed(4))), ...Enumerable.Range(0, 70_000).Select(i -> Container{ Handle: i == 69_999 ? box : nil, Height: 1 }) }, box)
        }),
        ("grid-with-a-far-row", () -> {
            let box = ElementHandle{}
            return Boxes(() -> Container{ Width: 400, Layout: Grid(GridTrack.Repeat(200, GridTrack.Fixed(2))){ AutoRows = GridTrack.Fixed(1) }, Grid.Place(Container{ Handle: box, Width: 5, Height: 5 }, column: 3, row: 90_000) }, box)
        }),
        ("svg-of-1000-paths", () -> {
            let paths = Enumerable.Range(0, 1000).Select(i -> "<path d='M${i % 900} ${i * 7 % 900}${string.Concat(Enumerable.Range(0, 8).Select(j -> "c${(i + j * 17) % 90 - 30} ${(i * 3 + j) % 90 - 30} ${(i * 7 + j) % 90 - 30} ${(i + j * 5) % 90 - 30} ${(i * 11 + j) % 90 - 40} ${(i * 13 + j) % 90 - 40}"))}z'/>")
            return N(SvgSource.Parse("<svg viewBox='0 0 1000 1000'>${string.Concat(paths)}</svg>").ViewBoxWidth)
        }),
        ("twenty-rounded-clips", () -> Colors(() -> {
            var inner Blob = Container{ Width: 100, Height: 100, BackgroundColor: Color.Black }
            for _ in 0 ... 20 { inner = Container{ Width: 100, Height: 100, BorderRadius: 20, Overflow: Overflow.Hidden, inner } }
            return inner
        }, 50, 50, 1, 1)),
        ("row-of-20000-children", () -> {
            let box = ElementHandle{}
            return Boxes(() -> Row(){ ...Enumerable.Range(0, 20_000).Select(i -> Container{ Handle: i == 19_999 ? box : nil, Width: 1, Height: 1, FlexShrink: 0 }) }, box)
        }),
        ("list-of-a-million-rows", () -> {
            let list = ElementHandle{}
            let host = Show(() -> Virtual(1_000_000, 20, i -> Container{ Height: 20 }){ Handle = list, Flex = 1 })
            list.ScrollToEnd()
            Frames(host, 60)
            return Join(list.IsAtEndY, N(list.ScrollRange.Y))
        }),
        ("editor-of-200000-lines", () -> {
            let editor = TextEditorController(string.Concat(Enumerable.Repeat("line\n", 200_000)))
            Show(() -> TextEditor(editor){ Width = 200, Height = 100 })
            editor.Execute(TextCommand(TextCommandKind.MoveDocumentEnd))
            editor.Execute(TextCommand.Insert("end"))
            return Join(editor.Document.LineCount, editor.Document.GetLineText(200_000))
        }),
        ("gradient-of-200-stops", () -> Colors(() -> Container{ Width: 200, Height: 10, BackgroundGradient: LinearGradient(90, Enumerable.Range(0, 200).Select(i -> i < 100 ? Color.Black : Color.White).ToArray()) }, 10, 5, 190, 5)),
        ("shadows-of-one-box", () -> Colors(() -> Container{ Width: 10, Height: 10, BoxShadows: Enumerable.Range(1, 100).Select(i -> BoxShadow(i, 0, 0, Color.Black)).ToArray() }, 105, 5, 115, 5)),
        ("path-of-20000-lines", () -> Colors(() -> Shape(VectorPath.Parse("M0 0" + string.Concat(Enumerable.Range(0, 20_000).Select(i -> " L${i % 100} ${i / 200.0:0.##}")) + " L0 100 Z", 100, 100), Color.Black){ Width = 100, Height = 100 }, 10, 50, 150, 50)),
        ("text-of-5000-spans", () -> {
            let text = ElementHandle{}
            Show(() -> Text(Enumerable.Range(0, 5000).Select(i -> TextSpan("a ", Style{ FontWeight: i % 2 == 0 ? 400 : 700 })).ToArray()){ Handle = text, FontFamily = "Test" })
            return "${text.BorderBox.Height > 100}"
        }),
        ("fifty-windows", () -> {
            for i in Enumerable.Range(0, 50) { Show(() -> Text("$i")) }
            return "open"
        }),
        ("clicks-that-rebuild-10000-times", () -> {
            let page = Page{}
            let host = Show(page)
            for _ in 0 ... 10_000 {
                page.Redraw()
                host.RenderFrame()
            }
            return "${page.Builds}"
        })
    }
}
