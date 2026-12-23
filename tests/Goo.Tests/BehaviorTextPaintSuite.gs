package GooTests

import Goo
import System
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
        runner.Add("TextPaint", "EntryIsHintedAgainAfterItsSizeSettles", () -> TestEntrySizeSettles(), false)
        runner.Add("TextPaint", "EditorFollowsPaintStyleChanges", () -> TestEditorPaintStyle(), false)
        runner.Add("TextPaint", "EditorKeepsItsPlaceWhenItsColorChanges", () -> TestEditorKeepsPlace(), false)
        runner.Add("TextPaint", "EditorFollowsInheritedColor", () -> TestEditorInheritedColor(), false)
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
