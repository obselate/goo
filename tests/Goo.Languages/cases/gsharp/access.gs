package GooCases

import Goo
import Goo.Embedding
import System
import System.Linq

shared class Access {
    private func Node(build Blob) AccessibilityNode {
        let adapter = Tree{}
        let host = Show(() -> Container{ AccessibilityRole: AccessibilityRole.Group, build })
        AccessibilityHost.SetAdapter(host.Window!!, adapter)
        host.RenderFrame()
        return adapter.Last!!.Root!!.Children[0]
    }

    let Cases [](string, Func[string]) = [](string, Func[string]){
        ("roles-by-default", () -> string.Join(" ", []Blob{
            Text("a"), Button{}, TextEntry{}, TextEditor(TextEditorController()), Image(Fill(Color.White)), Container{ Focusable: true }, Container{ OnClick: () -> { } },
            Container{ Height: 50, Overflow: Overflow.Scroll, Container{ Height: 900, FlexShrink: 0 } }, Virtual(3, 20, _ -> Text("a")){ Height = 50 }
        }.Select(blob -> Node(blob).Role))),
        ("name-of-a-button", () -> Join(Node(Button(Text("Save"))).Name, Node(Button(Text("Save")){ AccessibilityName = "Store" }).Name)),
        ("role-none-keeps-the-children", () -> Join(Node(Button(Text("a")){ AccessibilityRole = AccessibilityRole.None }).Role)),
        ("states", () -> {
            let node = Node(Container{
                AccessibilityRole: AccessibilityRole.TreeItem, AccessibilityName: "name",
                Accessibility: Accessibility{ Description: "text", Checked: AccessibilityChecked.Mixed, Expanded: true, Selected: true, Level: 2, PositionInSet: 3, SizeOfSet: 9, Busy: true, Required: true, Invalid: false, HasPopup: true, Live: AccessibilityLive.Polite, Atomic: true }
            })
            return Join(node.Role, node.Name, node.Description, node.Checked, node.Expanded, node.Selected, node.Level, node.PositionInSet, node.SizeOfSet, node.Busy, node.Required, node.Invalid, node.HasPopup, node.Live, node.Atomic)
        }),
        ("range-and-orientation", () -> {
            let node = Node(Container{ AccessibilityRole: AccessibilityRole.Slider, Accessibility: Accessibility{ Range: AccessibilityValue(5, 0, 10, "five"), Orientation: AccessibilityOrientation.Vertical } })
            return Join(node.ValueNow, node.ValueMinimum, node.ValueMaximum, node.ValueText, node.Orientation)
        }),
        ("grid-numbers", () -> {
            let node = Node(Container{ AccessibilityRole: AccessibilityRole.Grid, Accessibility: Accessibility{ RowCount: 5, ColumnCount: 6 }, Container{ AccessibilityRole: AccessibilityRole.GridCell, Accessibility: Accessibility{ RowIndex: 1, ColumnIndex: 2 } } })
            return Join(node.RowCount, node.ColumnCount, node.Children[0].RowIndex, node.Children[0].ColumnIndex)
        }),
        ("hidden-subtree", () -> Join(Node(Container{ AccessibilityRole: AccessibilityRole.Group, Container{ Accessibility: Accessibility{ Hidden: true }, Button{} }, Text("a") }).Children.Count)),
        ("links-between-elements", () -> {
            let label = ElementHandle{}
            let help = ElementHandle{}
            let node = Node(Container{ AccessibilityRole: AccessibilityRole.Group, Text("label"){ Handle = label }, Text("help"){ Handle = help }, Button{ Accessibility: Accessibility{ Relationships: AccessibilityRelationships{ LabelledBy: []ElementHandle{ label }, DescribedBy: []ElementHandle{ help, ElementHandle{} } } } } })
            let links = node.Children[2].Relationships
            return Join(links.LabelledBy.Single() == node.Children[0].Id, links.DescribedBy.Count, links.Controls.Count)
        }),
        ("actions-of-the-elements", () -> {
            var clicks = 0
            let field = ElementHandle{}
            var changed = ""
            let host = Show(() -> Column(Button(() -> clicks++){ Height = 20 }, TextEntry{ Handle: field, DefaultValue: "a", OnChange: value -> changed = value }))
            let act = (role AccessibilityRole, request AccessibilityActionRequest) -> {
                let done = host.PerformAccessibilityAction(host.Find(role)!!.Id, request)
                host.RenderFrame()
                return done
            }
            return Join(act(AccessibilityRole.Button, AccessibilityActionRequest(AccessibilityAction.Activate)), clicks, act(AccessibilityRole.TextInput, AccessibilityActionRequest.SetValue("new")), changed, act(AccessibilityRole.TextInput, AccessibilityActionRequest(AccessibilityAction.Focus)), field.IsFocused,
                act(AccessibilityRole.TextInput, AccessibilityActionRequest.SetSelection(1, 2)), host.Input.Editor!!.SelectionStart, act(AccessibilityRole.TextInput, AccessibilityActionRequest(AccessibilityAction.Blur)), field.IsFocused, act(AccessibilityRole.Button, AccessibilityActionRequest(AccessibilityAction.Expand)))
        }),
        ("own-actions", () -> {
            var log = ""
            let host = Show(() -> Button(() -> log += "click "){ AccessibilityRole = AccessibilityRole.ComboBox, Accessibility = Accessibility{ Actions: []AccessibilityAction{ AccessibilityAction.Expand }, OnAction: request -> {
                log += "${request.Action} "
                return request.Action == AccessibilityAction.Expand
            } } })
            let id = host.Find(AccessibilityRole.ComboBox)!!.Id
            return Join(host.PerformAccessibilityAction(id, AccessibilityActionRequest(AccessibilityAction.Expand)), host.PerformAccessibilityAction(id, AccessibilityActionRequest(AccessibilityAction.Activate)), log.TrimEnd())
        }),
        ("scroll-numbers", () -> {
            let box = ElementHandle{}
            let host = Show(() -> Container{ Handle: box, Width: 100, Height: 100, OverflowY: Overflow.Scroll, AccessibilityRole: AccessibilityRole.List, Container{ Height: 500, FlexShrink: 0 } })
            host.PerformAccessibilityAction(host.Find(AccessibilityRole.List)!!.Id, AccessibilityActionRequest.Scroll(0, 50))
            Frames(host, 60)
            let info = host.Find(AccessibilityRole.List)!!.ScrollInfo!!
            return Join(N(box.ScrollOffset.Y), N(info.Y), N(info.MaximumY), N(info.ViewportHeight))
        }),
        ("bounds", () -> {
            let node = Node(Container{ AccessibilityRole: AccessibilityRole.Group, Width: 50, Height: 50, Overflow: Overflow.Hidden, Container{ AccessibilityRole: AccessibilityRole.Image, Width: 100, Height: 100, FlexShrink: 0 } }).Children[0]
            return Join(N(node.Bounds.Width), N(node.VisibleBounds!!.Width))
        }),
        ("hit-test", () -> {
            let host = Show(() -> Column(Button{ Width: 50, Height: 50 }, Text("a"){ Height = 50 }))
            return Join(host.AccessibilityHitTest(10, 10) == host.Find(AccessibilityRole.Button)!!.Id, AccessibilityHost.HitTest(host.Window!!, 5, 60) == host.Find(AccessibilityRole.Text)!!.Id)
        }),
        ("tree-changes", () -> {
            let text = State[string]("a")
            let adapter = Tree{}
            let host = Show(() -> Text(text.Value))
            AccessibilityHost.SetAdapter(host.Window!!, adapter)
            host.RenderFrame()
            let version = adapter.Last!!.Version
            let id = host.Find(AccessibilityRole.Text)!!.Id
            text.Value = "b"
            host.RenderFrame()
            return Join(adapter.Last!!.Version > version, host.Find(AccessibilityRole.Text)!!.Id == id, Shown(host), AccessibilityHost.GetAdapter(host.Window!!) == adapter)
        }),
        ("modal-hides-the-rest", () -> {
            let host = Show(() -> Column(Button{ AccessibilityName: "back" }, Container{ FocusScope: FocusScopeOptions(true), Button{ AccessibilityName: "front" } }))
            Frames(host, 2)
            return Join(host.Find(AccessibilityRole.Button, "back") == nil, host.Find(AccessibilityRole.Button, "front") != nil)
        }),
        ("editor-metadata", () -> {
            let host = Show(() -> TextEditor(TextEditorController("one\ntwo")){ AutoFocus = true, Height = 50, ReadOnly = true })
            host.RenderFrame()
            let node = host.Find(AccessibilityRole.TextEditor)!!
            return Join(node.TextSnapshot!!.LineCount, node.SelectionStart, node.SelectionLength, node.Caret, node.Multiline, node.ReadOnly, node.Focused)
        }),
        ("attach-to-an-element", () -> {
            let target = ElementHandle{}
            let node = Node(Accessibility.Attach(Container{ AccessibilityRole: AccessibilityRole.Group, Button{ Handle: target } }, target, required: true, invalid: true)).Children[0]
            return Join(node.Role, node.Required, node.Invalid)
        }),
        ("request-checks", () -> Join(Error(() -> AccessibilityActionRequest(AccessibilityAction.SetValue)), AccessibilityActionRequest.SetValue("a").Value, AccessibilityActionRequest.Scroll(1, 2).ScrollY, AccessibilityActionRequest.SetSelection(1, 2, 3).SelectionCaret))
    }

    class Tree : AccessibilityAdapter {
        var Last AccessibilityTree?

        func Update(tree AccessibilityTree) { Last = tree }
    }
}
