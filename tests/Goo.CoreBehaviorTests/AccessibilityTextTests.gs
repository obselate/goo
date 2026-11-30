import Goo
import GooAndroidSmoke
import System
import System.Collections.Generic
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
        override func Build() Blob -> Container() {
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
        override func Build() Blob -> Container() {
            Container{Accessibility: Accessibility{Role: AccessibilityRole.Button, CustomRole: "override"}},
            Container{Accessibility: Accessibility{Role: AccessibilityRole.Custom, CustomRole: "custom control"}},
        }
    }

    @Fact
    func NativeRolesAndSparseGridReachAccessKit() {
        using let adapter = NativeAccessibilityAdapter()
        let window = Window{Size: LayoutSize(420, 760),  Root: SmokeApplication.CreateAccessibilityRoot()}
        window.AccessibilityAdapter = adapter
        try {
            window.UpdateTree()
            let dump = Dump(adapter)
            for role in []string{"Splitter", "TabPanel", "Toolbar", "Tooltip", "Grid", "GridCell", "ColumnHeader", "RowHeader"} {
                Assert.Contains(role, dump)
            }
            for property in []string{"row_index: 0", "column_index: 0", "row_index: 400", "column_index: 7", "row_count: 1000", "column_count: 20"} {
                Assert.Contains(property, dump)
            }
        } finally {
            window.Close()
        }
    }
    @Fact
    func NativeVirtualSetIndicesReachAccessKit() {
        using let adapter = NativeAccessibilityAdapter()
        let cell = VirtualFixtureCell(1000)
        let window = Window{Size: LayoutSize(100, 60),  Root: cell}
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
                Role: AccessibilityRole.TreeItem, PositionInSet: 2, SizeOfSet: 7, Level: 1,
            }
            cell.Fresh = true
            cell.Rebuild()
            window.UpdateTree()
            let tree = Dump(adapter)
            Assert.Contains("position_in_set: 2", tree)
            Assert.Contains("size_of_set: 7", tree)
            Assert.Contains("level: 0", tree)
            Assert.DoesNotContain("size_of_set: 1000", tree)
            cell.Role = AccessibilityRole.Group
            cell.Rebuild()
            window.UpdateTree()
            Assert.Matches("role: Group, [^}]*size_of_set: 7", Dump(adapter))
            cell.ItemAccessibility = Accessibility{
                Role: AccessibilityRole.TreeItem, PositionInSet: 2, SizeOfSet: 9, Level: 1,
            }
            cell.Fresh = true
            cell.Rebuild()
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
        let window = Window{Size: LayoutSize(180, 400),  Root: TextCell(content)}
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
        let transition = LayoutTransition(1000.0, Easing.Linear)
        var expanded = false
        let cell = SizedRootFixture(() -> Container{
            AlignItems: AlignItems.FlexStart,
            TextEditor{Controller: controller, Width: expanded ? 200 : 100,
                Height: expanded ? 80 : 40, LayoutTransition: transition},
        })
        let window = Window{Root: cell, Size: LayoutSize(300, 200), AccessibilityAdapter: adapter}
        try {
            window.UpdateTree()
            expanded = true
            cell.Rebuild()
            window.UpdateTree()
            window.UpdateTree(0.5)
            let editor = window.Tree!!.Children[0]
            Assert.InRange(editor.Rect.W, 101.0F, 199.0F)
            Assert.InRange(editor.Rect.H, 41.0F, 79.0F)
            let position = TextPosition{Offset: 1, Affinity: TextAffinity.Downstream}
            Assert.True(TextEditorLayouts.TryCaretRectForGeometry(editor, position, out var caret), "Caret rectangle")
            Assert.True(TextEditorLayouts.TryHitTestForGeometry(editor, caret.X, caret.Y + caret.H / 2,
                out var hit))
            Assert.Equal(position.Offset, hit.Offset)
            let rects = stackalloc[1]ElementRect
            Assert.True(TextGeometryQueries.CopyRangeRects(editor, TextRange(0, 5),
                TextCoordinateSpace.Element, rects, out var required))
            Assert.Equal(1, required)
            Assert.True(rects[0].Width > 0 && rects[0].Height > 0)
            let run = Assert.Single(Encode(adapter))
            Assert.Equal("hello", run.Text)
            Assert.True(run.Geometry && run.Bounds.Width > 0 && run.Bounds.Height > 0)
        } finally {
            window.Close()
        }
    }

    @Fact
    func BoundInactiveNativeAdapterDefersRebuildUntilDemand() {
        using let adapter = NativeAccessibilityAdapter()
        let window = Window{Size: LayoutSize(200, 100), Root: TextCell("hello"), AccessibilityAdapter: adapter}
        let nativeField = typeof(NativeAccessibilityAdapter).GetField("native", BindingFlags.Instance | BindingFlags.NonPublic)!!
        let managerField = typeof(Window).GetField("accessibility", BindingFlags.Instance | BindingFlags.NonPublic)!!
        try {
            nativeField.SetValue(adapter, nint(1))
            try {
                window.UpdateTree()
                let manager = cast[AccessibilityManager](managerField.GetValue(window)!!)
                Assert.False(manager.HasDemand)
                Assert.Null(window.Tree!!.AccessibilityNodeState)
                let hit = window.AccessibilityHitTest(5.0, 5.0)
                Assert.NotNull(hit)
                Assert.NotNull(window.Tree!!.AccessibilityNodeState)
                Assert.False(manager.HasDemand)
            } finally {
                nativeField.SetValue(adapter, nint(0))
            }
        } finally {
            window.Close()
        }
    }

    private class TextCell(content string) : Cell {
        override func Build() Blob -> Text{Content: content, FontSize: 20, TextWrap: TextWrap.Wrap}
    }

    shared {
        @DllImport("goo-accesskit-0.23", EntryPoint: "accesskit_tree_update_debug", CallingConvention: CallingConvention.Cdecl)
        private func TreeUpdateDebug(update nint) nint;
        @DllImport("goo-accesskit-0.23", EntryPoint: "accesskit_string_free", CallingConvention: CallingConvention.Cdecl)
        private func StringFree(value nint);
        private func Dump(adapter NativeAccessibilityAdapter, all bool = true) string {
            let update = nint(
                typeof(NativeAccessibilityAdapter).GetMethod("Encode", BindingFlags.Instance | BindingFlags.NonPublic)!!
                    .Invoke(adapter, []object? {all})!!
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
