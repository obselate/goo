import Goo
import Goo.Embedding
import System
import System.Collections.Generic
import System.Globalization
import System.Linq
import System.Reflection
import System.Runtime.InteropServices
import Xunit

class AccessibilityTextTests {
    @Fact
    func NativePasswordEntryRetainsProtectedRole() {
        using let adapter = NativeAccessibilityAdapter()
        let window = Window{Root: PasswordEntryCell(), AccessibilityAdapter: adapter}
        try {
            window.UpdateTree()
            let dump = Dump(adapter)
            Assert.Contains("role: PasswordInput", dump)
            Assert.Contains("role: TextInput", dump)
            Assert.DoesNotContain("secret", dump)
        } finally {
            window.Close()
        }
    }

    private class PasswordEntryCell : Cell {
        protected override func Build() Blob -> Container(){
            TextEntry{Value: "plain"},
            TextEntry{Value: "secret", Password: true},
        }
    }

    @Fact
    func CustomRoleDescriptionDoesNotOverrideNativeButtonRole() {
        using let adapter = NativeAccessibilityAdapter()
        let window = Window{Root: CustomRoleCell(), AccessibilityAdapter: adapter}
        try {
            window.UpdateTree()
            let dump = Dump(adapter)
            Assert.Contains("role: Button", dump)
            Assert.DoesNotContain("role_description: \"override\"", dump)
            Assert.Contains("role_description: \"custom control\"", dump)
        } finally {
            window.Close()
        }
    }

    private class CustomRoleCell : Cell {
        protected override func Build() Blob -> Container(){
            Container{Accessibility: Accessibility{Role: AccessibilityRole.Button, CustomRole: "override"}},
            Container{Accessibility: Accessibility{Role: AccessibilityRole.Custom, CustomRole: "custom control"}},
        }
    }

    @Fact
    func NativeRolesAndSparseGridReachAccessKit() {
        using let adapter = NativeAccessibilityAdapter()
        let window = Window{Size: LayoutSize(420, 760), Root: AccessibilitySmokeCell{}}
        window.AccessibilityAdapter = adapter
        try {
            window.UpdateTree()
            let dump = Dump(adapter)
            for role in[]string{
                "Splitter",
                "TabPanel",
                "Toolbar",
                "Tooltip",
                "Grid",
                "GridCell",
                "ColumnHeader",
                "RowHeader"
            } {
                Assert.Contains(role, dump)
            }
            for property in[]string{
                "row_index: 0",
                "column_index: 0",
                "row_index: 400",
                "column_index: 7",
                "row_count: 1000",
                "column_count: 20"
            } {
                Assert.Contains(property, dump)
            }
        } finally {
            window.Close()
        }
    }

    private class AccessibilitySmokeCell : Cell {
        private var divider float64 = 40.0
        protected override func Build() Blob -> Container(){
            .Gap: 8,
            Container(){
                .Height: 20,
                .Focusable: true,
                .Accessibility: Accessibility{
                    Role: AccessibilityRole.Separator,
                    Name: "Resize divider",
                    Range: AccessibilityValue{Now: divider, Minimum: 0.0, Maximum: 100.0},
                    Orientation: AccessibilityOrientation.Vertical,
                    Actions: []AccessibilityAction{AccessibilityAction.SetValue},
                    OnAction: (request AccessibilityActionRequest) -> {
                        if !Double.TryParse(
                            request.Value,
                            NumberStyles.Float,
                            CultureInfo.InvariantCulture,
                            out var value
                        ) {
                            return false
                        }
                        divider = Math.Clamp(value, 0.0, 100.0)
                        Rebuild()
                        return true
                    },
                },
            },
            Container(){
                .Height: 20,
                .Accessibility: Accessibility{Role: AccessibilityRole.TabPanel, Name: "Details panel"}
            },
            Container(){
                .Height: 20,
                .Accessibility: Accessibility{Role: AccessibilityRole.Toolbar, Name: "Document tools"}
            },
            Text{
                Content: "Help text",
                Accessibility: Accessibility{Role: AccessibilityRole.Tooltip, Name: "Context help"}
            },
            Container(){
                .Accessibility: Accessibility{
                    Role: AccessibilityRole.Grid,
                    Name: "Sparse grid",
                    RowCount: 1000,
                    ColumnCount: 20
                },
                Text{
                    Content: "Heading",
                    Accessibility: Accessibility{
                        Role: AccessibilityRole.ColumnHeader,
                        Name: "Column heading",
                        RowIndex: 0,
                        ColumnIndex: 7,
                    }
                },
                Container(){
                    .Accessibility: Accessibility{Role: AccessibilityRole.Row, RowIndex: 400},
                    Text{
                        Content: "Record",
                        Accessibility: Accessibility{
                            Role: AccessibilityRole.RowHeader,
                            Name: "Row heading",
                            RowIndex: 400,
                            ColumnIndex: 0,
                        }
                    },
                    Text{
                        Content: "Value",
                        Accessibility: Accessibility{
                            Role: AccessibilityRole.GridCell,
                            Name: "Sparse value",
                            RowIndex: 400,
                            ColumnIndex: 7,
                        }
                    },
                },
            },
        }
    }

    @Fact
    func NativeVirtualSetIndicesReachAccessKit() {
        using let adapter = NativeAccessibilityAdapter()
        let cell = VirtualFixtureCell(1000)
        let window = Window{Size: LayoutSize(100, 60), Root: cell}
        window.AccessibilityAdapter = adapter
        try {
            window.UpdateTree()
            let first = Dump(adapter)
            Assert.Contains("position_in_set: 0", first)
            Assert.Contains("size_of_set: 1000", first)
            Assert.True(cell.Handle.JumpTo(0.0, 10000.0))
            window.UpdateTree()
            let scrolled = Dump(adapter)
            Assert.Contains("position_in_set: 499", scrolled)
            Assert.Contains("size_of_set: 1000", scrolled)
            Assert.DoesNotContain("position_in_set: 0", scrolled)
            cell.Role = AccessibilityRole.Tree
            cell.ItemAccessibility = Accessibility{
                Role: AccessibilityRole.TreeItem,
                PositionInSet: 2,
                SizeOfSet: 7,
                Level: 1,
            }
            cell.Fresh = true
            cell.RequestRebuild()
            window.UpdateTree()
            let tree = Dump(adapter)
            Assert.Contains("position_in_set: 2", tree)
            Assert.Contains("size_of_set: 7", tree)
            Assert.Contains("level: 0", tree)
            Assert.DoesNotContain("size_of_set: 1000", tree)
            cell.Role = AccessibilityRole.Group
            cell.RequestRebuild()
            window.UpdateTree()
            Assert.Matches("role: Group, [^}]*size_of_set: 7", Dump(adapter))
            cell.ItemAccessibility = Accessibility{
                Role: AccessibilityRole.TreeItem,
                PositionInSet: 2,
                SizeOfSet: 9,
                Level: 1,
            }
            cell.Fresh = true
            cell.RequestRebuild()
            window.UpdateTree()
            Assert.Matches("role: Group, [^}]*size_of_set: 9", Dump(adapter, false))
        } finally {
            window.Close()
        }
    }

    @Fact
    func NativeTextGeometrySurvivesWrappingBidiAndResize() {
        const content = "Hello שלום world again and again"
        using let adapter = NativeAccessibilityAdapter()
        let window = Window{Size: LayoutSize(180, 400), Root: TextCell(content)}
        window.AccessibilityAdapter = adapter
        try {
            window.UpdateTree()
            let initial = Encode(adapter)
            Assert.Equal(content, string.Concat(initial.Select((run NativeAccessibilityTextRun) -> run.Text)))
            Assert.All(initial, (run NativeAccessibilityTextRun) -> Assert.True(run.Geometry, run.Text))
            Assert.Contains(initial, (run NativeAccessibilityTextRun) -> run.Direction == uint8(1))
            let initialLines = initial.Select((run NativeAccessibilityTextRun) -> run.Bounds.Y).Distinct().Count()
            Assert.True(initialLines > 1)
            window.Size = LayoutSize(110, window.Size.Height)
            window.UpdateTree()
            let resized = Encode(adapter)
            Assert.Equal(content, string.Concat(resized.Select((run NativeAccessibilityTextRun) -> run.Text)))
            Assert.All(resized, (run NativeAccessibilityTextRun) -> Assert.True(run.Geometry, run.Text))
            Assert.True(
                resized.Select((run NativeAccessibilityTextRun) -> run.Bounds.Y).Distinct().Count() > initialLines
            )
        } finally {
            window.Close()
        }
    }

    @Fact
    func EditorGeometrySurvivesLayoutSizeTransition() {
        using let controller = TextEditorController(TextDocument("hello"))
        using let adapter = NativeAccessibilityAdapter()
        let transition = LayoutTransition(TimeSpan.FromMilliseconds(1000.0), Easing.Linear)
        var expanded = false
        let cell = SizedRootFixture(
            () -> Container{
                AlignItems: AlignItems.Start,
                TextEditor{
                    Controller: controller,
                    Width: expanded ? 200 : 100,
                    Height: expanded ? 80 : 40,
                    LayoutTransition: transition
                },
            }
        )
        let window = Window{Root: cell, Size: LayoutSize(300, 200), AccessibilityAdapter: adapter}
        try {
            window.UpdateTree()
            expanded = true
            cell.RequestRebuild()
            window.UpdateTree()
            window.UpdateTree(0.5)
            let editor = window.Tree!!.Children[0]
            Assert.InRange(editor.Rect.W, 101.0F, 199.0F)
            Assert.InRange(editor.Rect.H, 41.0F, 79.0F)
            let position = TextPosition{Offset: 1, Affinity: TextAffinity.Downstream}
            Assert.True(TextEditorLayouts.TryCaretRectForGeometry(editor, position, out var caret), "Caret rectangle")
            Assert.True(TextEditorLayouts.TryHitTestForGeometry(editor, caret.X, caret.Y + caret.H / 2, out var hit))
            Assert.Equal(position.Offset, hit.Offset)
            let rects = stackalloc[1]ElementRect
            Assert.True(
                TextGeometryQueries.CopyRangeRects(
                    editor,
                    TextRange(0, 5),
                    TextCoordinateSpace.Element,
                    rects,
                    out var required
                )
            )
            Assert.Equal(1, required)
            Assert.True(rects[0].Width > 0 && rects[0].Height > 0)
            let run = Assert.Single(Encode(adapter))
            Assert.Equal("hello", run.Text)
            Assert.True(run.Geometry && run.Bounds.Width > 0 && run.Bounds.Height > 0)
        } finally {
            window.Close()
        }
    }

    private class TextCell(content string) : Cell {
        protected override func Build() Blob -> Text{Content: content, FontSize: 20, TextWrap: TextWrap.Wrap}
    }

    @Fact
    func AccessibilityTopDownBoundsMatchTransformGeometry() {
        let cell = NestedScrollAccessibilityCell()
        let adapter = AccessibilityTestAdapter()
        let win = Window{Root: cell, Size: LayoutSize(260, 200), UiScale: 1.25}
        win.AccessibilityAdapter = adapter
        try {
            win.UpdateTree()
            cell.Outer.JumpTo(0.0, 27.0)
            cell.Inner.JumpTo(0.0, 73.0)
            win.UpdateTree(0.016)
            guard let root = adapter.Tree?.Root else {
                Assert.Fail("Expected published accessibility tree root")
                return
            }
            let manager = win.CaptureDiagnosticsAccessibility(win.Tree)
            var checkedCount int32 = 0
            VerifyAccessibilityBounds(root, manager, win.Size.Width, win.Size.Height, &checkedCount)
            Assert.True(checkedCount >= 18)
        } finally {
            cell.Controller.Dispose()
            win.Close()
        }
    }

    private func VerifyAccessibilityBounds(
        node AccessibilityNode,
        manager AccessibilityManager,
        width float64,
        height float64,
        ref count int32
    ) {
        if let treeNode = manager.NodeFor(node.Id) {
            count++
            let expectedBounds = ElementHandles.BorderBox(treeNode)
            Assert.Equal(expectedBounds.X, node.Bounds.X, 4)
            Assert.Equal(expectedBounds.Y, node.Bounds.Y, 4)
            Assert.Equal(expectedBounds.Width, node.Bounds.Width, 4)
            Assert.Equal(expectedBounds.Height, node.Bounds.Height, 4)
            let expectedVisible = TransformGeometry.VisibleBoundsToWindow(treeNode, expectedBounds, width, height)
            Assert.Equal(expectedVisible == nil, node.VisibleBounds == nil)
            if let exp = expectedVisible, let act = node.VisibleBounds {
                Assert.Equal(exp.X, act.X, 4)
                Assert.Equal(exp.Y, act.Y, 4)
                Assert.Equal(exp.Width, act.Width, 4)
                Assert.Equal(exp.Height, act.Height, 4)
            }
        }
        for child in node.Children {
            VerifyAccessibilityBounds(child, manager, width, height, &count)
        }
    }

    shared {
        @DllImport(
            "goo-accesskit-0.23",
            EntryPoint: "accesskit_tree_update_debug",
            CallingConvention: CallingConvention.Cdecl
        )
        private func TreeUpdateDebug(update nint) nint;

        @DllImport(
            "goo-accesskit-0.23",
            EntryPoint: "accesskit_string_free",
            CallingConvention: CallingConvention.Cdecl
        )
        private func StringFree(value nint);

        private func Dump(adapter NativeAccessibilityAdapter, all bool = true) string {
            let update = nint(
                typeof(NativeAccessibilityAdapter).GetMethod(
                    "Encode",
                    BindingFlags.Instance | BindingFlags.NonPublic
                )!!.Invoke(adapter, []object? {all})!!
            )
            try {
                let text = TreeUpdateDebug(update)
                try {
                    return Marshal.PtrToStringUTF8(text)!!
                } finally {
                    StringFree(text)
                }
            } finally {
                AccessKitNative.TreeUpdateFree(update)
            }
        }

        private func Encode(adapter NativeAccessibilityAdapter)[]NativeAccessibilityTextRun {
            let type = typeof(NativeAccessibilityAdapter)
            let update = nint(
                type.GetMethod("Encode", BindingFlags.Instance | BindingFlags.NonPublic)!!.Invoke(
                    adapter,
                    []object? {true}
                )!!
            )
            AccessKitNative.TreeUpdateFree(update)
            let cache = cast[Dictionary[int64, NativeAccessibilityNodeCache]](
                type.GetField("cache", BindingFlags.Instance | BindingFlags.NonPublic)!!.GetValue(adapter)!!
            )
            return cache.Values.SelectMany((node NativeAccessibilityNodeCache) -> node.Runs).ToArray()
        }
    }
}

private class NestedScrollAccessibilityCell : Cell {
    internal let Outer ElementHandle = ElementHandle()
    internal let Inner ElementHandle = ElementHandle()
    internal let Doc TextDocument = TextDocument("line one\nline two\nline three\nline four\nline five")
    internal let Controller TextEditorController

    public init() {
        Controller = TextEditorController(Doc)
    }

    protected override func Build() Blob {
        let inner = Column{
            Handle: Inner,
            Width: 220,
            Height: 110,
            OverflowY: Overflow.Scroll,
            ScrollbarY: Scrollbar{Thickness: 12, Visibility: ScrollbarVisibility.Always},
        }
        for i in 0 ... 16 {
            inner.Children.Add(
                Container{
                    Height: 24,
                    Focusable: true,
                    Accessibility: Accessibility{Role: AccessibilityRole.Button, Name: "Row " + i.ToString()},
                    Children: []Blob{Text("Row " + i.ToString())},
                }
            )
        }
        return Column{
            Handle: Outer,
            Width: 260,
            Height: 200,
            OverflowY: Overflow.Scroll,
            ScrollbarY: Scrollbar{Thickness: 10, Visibility: ScrollbarVisibility.Always},
            Children: []Blob{
                Container{
                    Height: 35,
                    Accessibility: Accessibility{Role: AccessibilityRole.Heading, Name: "Header", Level: 1}
                },
                inner,
                TextEditor{Controller: Controller, Width: 220, Height: 70},
                Container{Height: 120, Accessibility: Accessibility{Role: AccessibilityRole.Button, Name: "Footer"}},
            },
        }
    }
}
