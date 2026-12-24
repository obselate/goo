package GooTests

import Goo
import System
import System.IO
import System.Collections.Generic
import System.Linq
import System.Runtime.InteropServices

/// Compiles a mounted tree with an offline glyph atlas whose uploads can be held in flight.
internal sealed class TextPaintScene : IDisposable {
    private const AtlasBytes int32 = 1048576

    internal let Host TestHost = TestHost()
    private let root NavTestCell
    private let win Window
    private let staging nint = Marshal.AllocHGlobal(AtlasBytes)
    private let atlases VulkanTextAtlasSet
    private let text VulkanTextScene
    private let compiler VulkanSceneCompiler = VulkanSceneCompiler()

    internal prop Deferred bool { get -> text.ResourceDeferred }
    internal prop Underlines int32 { get -> compiler.Frame.UnderlineCount }

    internal init(build Func[Blob]) {
        root = NavTestCell(build)
        win = Host.Mount(root, 320, 240)
        atlases = VulkanTextAtlasSet(uint64(AtlasBytes), nativeTestStaging: staging)
        text = VulkanTextScene(atlases)
        compiler.SetTextScene(text)
    }

    internal func Rebuild() {
        root.Refresh()
        Host.Pump(1)
    }

    internal func Compile() {
        text.BeginCompile(uint64.MaxValue, 1.0F)
        let _ = compiler.Compile(win.Tree, Color.White, 320.0F, 240.0F)
    }

    internal func Editor() Node -> FindEditor(win.Tree!!)!!

    private func FindEditor(node Node) Node? {
        if node.Kind == NodeKind.Editor { return node }
        for child in node.Children { if let found = FindEditor(child) { return found } }
        return nil
    }

    internal func HoldUploads() { text.PrepareUpload() }

    internal func ReleaseUploads() {
        let _ = atlases.AbortUploads()
        text.RestoreUpload()
    }

    internal func Segments(color Color) List[VulkanRetainedTextSegment] {
        let packed = color.ToPackedRgba()
        let found = List[VulkanRetainedTextSegment]()
        for i in 0 ... compiler.Frame.CachedTextSegmentCount {
            if let segment = compiler.Frame.CachedTextSegments[i].Segment && segment.Color == packed {
                found.Add(segment)
            }
        }
        return found
    }

    internal func Glyphs(color Color) int32 {
        var count = 0
        for segment in Segments(color) { count += segment.GlyphCount }
        return count
    }

    public func Dispose() {
        Host.Dispose()
        atlases.Dispose()
        Marshal.FreeHGlobal(staging)
    }
}

internal shared class BehaviorTextPaintSuite {
    private let Ink Color = Color.Rgb(12, 34, 56)
    private let NewInk Color = Color.Rgb(200, 100, 50)

    internal func Register(runner TestRunner) {
        runner.Add("TextPaint", "TextIsPaintedAfterItsGlyphsWereDeferred", () -> TestDeferred(
            () -> Text{ Content: "glyphs", Color: Ink }), false)
        runner.Add("TextPaint", "EntryIsPaintedAfterItsGlyphsWereDeferred", () -> TestDeferred(
            () -> TextEntry{ Value: "glyphs", Color: Ink, Width: Length.Px(120) }), false)
        runner.Add("TextPaint", "EntryPlaceholderIsPaintedAfterItsGlyphsWereDeferred", () -> TestDeferred(
            () -> TextEntry{ Placeholder: "glyphs", PlaceholderColor: Ink, Width: Length.Px(120) }), false)
        runner.Add("TextPaint", "EditorIsPaintedAfterItsGlyphsWereDeferred", () -> TestDeferredEditor(), false)
        runner.Add("TextPaint", "PainterTextIsPaintedAfterItsGlyphsWereDeferred", () -> TestDeferred(
            () -> Shape{
                Width: Length.Px(120),
                Height: Length.Px(30),
                Draw: (p Painter, _ LayoutSize) -> p.Text("glyphs", Point{ X: 2.0, Y: 2.0 }, Style{ Color: Ink })
            }), false)
        runner.Add("TextPaint", "DefaultFontDoesNotDependOnEarlierLookups", () -> TestDefaultFontIsStable())
        runner.Add("TextPaint", "WindowsFontsAreFoundByNameAndStyle", () -> TestWindowsFonts())
        runner.Add("TextPaint", "ShortFontFileNamesKeepTheirStyle", () -> TestShortFontFileNames())
        runner.Add("TextPaint", "MacDefaultFontKeepsItsFamily", () -> TestMacDefaultFontKeepsItsFamily())
        runner.Add("TextPaint", "EntryIsHintedAgainAfterItsSizeSettles", () -> TestEntrySizeSettles(), false)
        runner.Add("TextPaint", "EditorFollowsPaintStyleChanges", () -> TestEditorPaintStyle(), false)
        runner.Add("TextPaint", "EditorKeepsItsPlaceWhenItsColorChanges", () -> TestEditorKeepsPlace(), false)
        runner.Add("TextPaint", "EditorFollowsInheritedColor", () -> TestEditorInheritedColor(), false)
    }

    private func TestDefaultFontIsStable() {
        let used = FileSystemFontResolver()
        used.Find("No Such Font", 400, false)
        for weight in []int32{ 300, 400, 600, 700 } {
            for italic in []bool{ false, true } {
                Check.Equal(Describe(FileSystemFontResolver().Find("sans-serif", weight, italic)),
                    Describe(used.Find("sans-serif", weight, italic)), "Default font at $weight, italic $italic")
            }
        }
    }

    private func TestWindowsFonts() {
        if !OperatingSystem.IsWindows() { return }
        for weight in []int32{ 100, 325, 326, 375, 376, 500, 501, 649, 650, 799, 800, 900 } {
            for italic in []bool{ false, true } {
                Check.Equal(Describe(FileSystemFontResolver().Find("Segoe UI", weight, italic)),
                    Describe(FileSystemFontResolver().Find("sans-serif", weight, italic)),
                    "Segoe UI and the default font at $weight, italic $italic")
                Check.Equal(Describe(FileSystemFontResolver().Find("Consolas", weight, italic)),
                    Describe(FileSystemFontResolver().Find("monospace", weight, italic)),
                    "Consolas and the monospace font at $weight, italic $italic")
            }
        }
        let fonts = Environment.GetFolderPath(Environment.SpecialFolder.Fonts)
        var found = 0
        for line in []string{
            "sans-serif,300,seguili.ttf,italic", "sans-serif,350,segoeuisl.ttf", "sans-serif,400,segoeui.ttf",
            "sans-serif,600,seguisb.ttf", "sans-serif,600,seguisbi.ttf,italic", "sans-serif,700,segoeuib.ttf",
            "sans-serif,900,seguibl.ttf", "monospace,700,consolab.ttf", "Segoe UI,600,seguisb.ttf",
            "Segoe UI Semibold,400,seguisb.ttf", "Arial,400,arial.ttf", "Georgia,700,georgiab.ttf",
            "Verdana,400,verdanai.ttf,italic", "Times New Roman,400,times.ttf", "Courier New,700,courbd.ttf",
            "Yu Gothic,400,YuGothR.ttc", "MS UI Gothic,400,msgothic.ttc#1", "Yu Gothic UI,700,YuGothB.ttc#1",
            "Yu Gothic UI,600,YuGothB.ttc#2"
        } {
            let part = line.Split(',')
            let file = part[2].Split('#')
            if !File.Exists(Path.Combine(fonts, file[0])) { continue }
            found += 1
            Check.Equal(file[0] + "#" + (file.Length > 1 ? file[1] : "0"),
                Describe(FileSystemFontResolver().Find(part[0], Int32.Parse(part[1]), part.Length > 3)), line)
        }
        Check.True(found > 0, "Windows has at least one of these fonts")
    }

    private func TestShortFontFileNames() {
        let fonts = FileSystemFontResolver([]string{ "arial.ttf", "arialbd.ttf", "arialbi.ttf", "ariali.ttf" })
        Check.Equal("arial.ttf#0", Describe(fonts.Find("Arial", 400, false)))
        Check.Equal("arialbd.ttf#0", Describe(fonts.Find("Arial", 700, false)))
        Check.Equal("ariali.ttf#0", Describe(fonts.Find("Arial", 400, true)))
        Check.Equal("arialbi.ttf#0", Describe(fonts.Find("Arial", 700, true)))
    }

    private func TestMacDefaultFontKeepsItsFamily() {
        let fonts = FileSystemFontResolver([]string{
            "Arial Bold Italic.ttf", "Arial Bold.ttf", "Arial Italic.ttf", "Arial.ttf", "SFNS.ttf", "SFNSItalic.ttf",
            "SFNSMono.ttf"
        })
        for weight in []int32{ 300, 400, 600, 700, 900 } {
            Check.Equal("SFNS.ttf#0", Describe(fonts.Find("sans-serif", weight, false)), "Default font at $weight")
            Check.Equal("SFNSItalic.ttf#0", Describe(fonts.Find("sans-serif", weight, true)), "Italic at $weight")
        }
    }

    private func Describe(font SystemFontMatch?) string {
        if let f = font { return Path.GetFileName(f.Path) + "#" + f.FaceIndex.ToString() }
        return "none"
    }

    private func TestDeferred(make Func[Blob]) {
        var show = false
        using let scene = TextPaintScene(() -> {
            let children = List[Blob]{ Text("warm") }
            if show {
                children.Add(Row{
                    Width: Length.Px(200),
                    Height: Length.Px(40),
                    OverflowX: Overflow.Hidden,
                    OverflowY: Overflow.Hidden,
                    Children: []Blob{ make() }
                })
            }
            return Column{ Width: Length.Px(320), Height: Length.Px(240), Children: children.ToArray() }
        })
        scene.Compile()
        scene.HoldUploads()

        show = true
        scene.Rebuild()
        scene.Compile()
        Check.True(scene.Deferred, "New glyphs must wait for the upload in flight")
        Check.Equal(0, scene.Glyphs(Ink))

        scene.ReleaseUploads()
        scene.Compile()
        Check.False(scene.Deferred)
        Check.Equal(6, scene.Glyphs(Ink), "Glyphs after the upload completed")

        scene.Compile()
        Check.Equal(6, scene.Glyphs(Ink), "Glyphs replayed from the cache")
    }

    private func TestDeferredEditor() {
        using let controller = TextEditorController(TextDocument("glyphs"))
        TestDeferred(() -> TextEditor{
            Controller: controller,
            Color: Ink,
            Width: Length.Px(120),
            Height: Length.Px(30)
        })
    }

    private func TestEntrySizeSettles() {
        var size = 16.0
        using let scene = TextPaintScene(() -> Container{
            Width: Length.Px(320),
            Height: Length.Px(240),
            Children: []Blob{
                TextEntry{
                    Value: "glyphs", Color: Ink, FontSize: Length.Px(size),
                    Width: Length.Px(200), Height: Length.Px(60)
                }
            }
        })
        scene.Compile()
        for next in []float64{17.0, 18.0} {
            size = next
            scene.Rebuild()
            scene.Compile()
        }
        Check.True(scene.Segments(Ink)[0].Unfitted, "Text that keeps changing size is not hinted")

        scene.Compile()
        Check.False(scene.Segments(Ink)[0].Unfitted, "Text must be hinted once its size settles")
    }

    private func TestEditorPaintStyle() {
        using let controller = TextEditorController(TextDocument("glyphs"))
        var color = Ink
        var decoration = TextDecoration.None
        var strokeColor = Color.Transparent
        var shadows = Array.Empty[TextShadow]()
        using let scene = TextPaintScene(() -> TextEditor{
            Controller: controller,
            Color: color,
            TextDecoration: decoration,
            TextStrokeWidth: Length.Px(1),
            TextStrokeColor: strokeColor,
            TextShadows: shadows,
            Width: Length.Px(200),
            Height: Length.Px(60)
        })
        scene.Compile()
        Check.Equal(6, scene.Glyphs(Ink))

        color = NewInk
        scene.Rebuild()
        scene.Compile()
        Check.Equal(0, scene.Glyphs(Ink), "Glyphs in the old color")
        Check.Equal(6, scene.Glyphs(NewInk), "Glyphs in the new color")

        let accent = Color.Rgb(1, 2, 3)
        strokeColor = accent
        scene.Rebuild()
        scene.Compile()
        Check.Equal(6, scene.Glyphs(accent), "Stroked glyphs")

        strokeColor = Color.Transparent
        shadows = []TextShadow{ TextShadow(1.0, 1.0, 0.0, accent) }
        scene.Rebuild()
        scene.Compile()
        Check.Equal(6, scene.Glyphs(accent), "Shadow glyphs")

        shadows = Array.Empty[TextShadow]()
        decoration = TextDecoration.Underline
        scene.Rebuild()
        scene.Compile()
        Check.Equal(0, scene.Glyphs(accent))
        Check.Equal(1, scene.Underlines, "Underlines")
    }

    private func TopLine(scene TextPaintScene) (int32, float32) {
        let line = scene.Editor().EditorState!!.Layout!!.Lines[0]
        return (line.SourceStart, line.Top)
    }

    private func TestEditorKeepsPlace() {
        let line = "wrapped words fill several rows in a narrow editor"
        using let controller = TextEditorController(TextDocument(string.Join('\n', Enumerable.Repeat(line, 60))))
        let handle = ElementHandle()
        var color = Ink
        using let scene = TextPaintScene(() -> TextEditor{
            Handle: handle,
            Controller: controller,
            Color: color,
            Width: Length.Px(120),
            Height: Length.Px(100)
        })
        for y in 0 ... 20 {
            controller.ScrollTo(0.0, float64(y) * 60.0)
            scene.Host.Pump(1)
            scene.Compile()
        }
        let offset = handle.ScrollOffset
        let extent = handle.ScrollRange
        let top = TopLine(scene)

        color = NewInk
        scene.Rebuild()
        scene.Compile()
        Check.True(scene.Glyphs(NewInk) > 0)
        Check.Equal(0, scene.Glyphs(Ink))
        Check.Equal(offset, handle.ScrollOffset)
        Check.Equal(extent, handle.ScrollRange)
        Check.Equal(top, TopLine(scene), "First laid out line")
    }

    private func TestEditorInheritedColor() {
        using let controller = TextEditorController(TextDocument("glyphs"))
        var color = Ink
        using let scene = TextPaintScene(() -> Container{
            Width: Length.Px(320),
            Height: Length.Px(240),
            Color: color,
            Children: []Blob{
                TextEditor{ Controller: controller, Width: Length.Px(200), Height: Length.Px(60) }
            }
        })
        scene.Compile()
        Check.Equal(6, scene.Glyphs(Ink))

        color = NewInk
        scene.Rebuild()
        scene.Compile()
        Check.Equal(6, scene.Glyphs(NewInk), "Inherited color")
    }
}
