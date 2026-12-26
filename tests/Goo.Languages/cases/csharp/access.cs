using Goo;
using Goo.Embedding;
using static Kit;

static class Access
{
    private static AccessibilityNode Node(Blob build)
    {
        var adapter = new Tree();
        var host = Show(() => new Container(build) { AccessibilityRole = AccessibilityRole.Group });
        AccessibilityHost.SetAdapter(host.Window!, adapter);
        host.RenderFrame();
        return adapter.Last!.Root!.Children[0];
    }

    public static readonly (string, Func<string>)[] Cases =
    [
        ("roles-by-default", () => string.Join(" ", new Blob[]
        {
            new Text("a"), new Button(), new TextEntry(), new TextEditor(new TextEditorController()), new Image(Fill(Color.White)), new Container { Focusable = true }, new Container { OnClick = () => { } },
            new Container(new Container { Height = 900, FlexShrink = 0 }) { Height = 50, Overflow = Overflow.Scroll }, new Virtual(3, 20, _ => new Text("a")) { Height = 50 }
        }.Select(blob => Node(blob).Role))),
        ("name-of-a-button", () => Join(Node(new Button(new Text("Save"))).Name, Node(new Button(new Text("Save")) { AccessibilityName = "Store" }).Name)),
        ("role-none-keeps-the-children", () => Join(Node(new Button(new Text("a")) { AccessibilityRole = AccessibilityRole.None }).Role)),
        ("states", () =>
        {
            var node = Node(new Container
            {
                AccessibilityRole = AccessibilityRole.TreeItem, AccessibilityName = "name",
                Accessibility = new Accessibility { Description = "text", Checked = AccessibilityChecked.Mixed, Expanded = true, Selected = true, Level = 2, PositionInSet = 3, SizeOfSet = 9, Busy = true, Required = true, Invalid = false, HasPopup = true, Live = AccessibilityLive.Polite, Atomic = true }
            });
            return Join(node.Role, node.Name, node.Description, node.Checked, node.Expanded, node.Selected, node.Level, node.PositionInSet, node.SizeOfSet, node.Busy, node.Required, node.Invalid, node.HasPopup, node.Live, node.Atomic);
        }),
        ("range-and-orientation", () =>
        {
            var node = Node(new Container { AccessibilityRole = AccessibilityRole.Slider, Accessibility = new Accessibility { Range = new AccessibilityValue(5, 0, 10, "five"), Orientation = AccessibilityOrientation.Vertical } });
            return Join(node.ValueNow, node.ValueMinimum, node.ValueMaximum, node.ValueText, node.Orientation);
        }),
        ("grid-numbers", () =>
        {
            var node = Node(new Container(new Container { AccessibilityRole = AccessibilityRole.GridCell, Accessibility = new Accessibility { RowIndex = 1, ColumnIndex = 2 } }) { AccessibilityRole = AccessibilityRole.Grid, Accessibility = new Accessibility { RowCount = 5, ColumnCount = 6 } });
            return Join(node.RowCount, node.ColumnCount, node.Children[0].RowIndex, node.Children[0].ColumnIndex);
        }),
        ("hidden-subtree", () => Join(Node(new Container(new Container(new Button()) { Accessibility = new Accessibility { Hidden = true } }, new Text("a")) { AccessibilityRole = AccessibilityRole.Group }).Children.Count)),
        ("links-between-elements", () =>
        {
            ElementHandle label = new(), help = new();
            var node = Node(new Container(new Text("label") { Handle = label }, new Text("help") { Handle = help }, new Button { Accessibility = new Accessibility { Relationships = new AccessibilityRelationships { LabelledBy = [label], DescribedBy = [help, new ElementHandle()] } } }) { AccessibilityRole = AccessibilityRole.Group });
            var links = node.Children[2].Relationships;
            return Join(links.LabelledBy.Single() == node.Children[0].Id, links.DescribedBy.Count, links.Controls.Count);
        }),
        ("actions-of-the-elements", () =>
        {
            var clicks = 0;
            var field = new ElementHandle();
            var changed = "";
            var host = Show(() => new Column(new Button(() => clicks++) { Height = 20 }, new TextEntry { Handle = field, DefaultValue = "a", OnChange = value => changed = value }));
            bool Do(AccessibilityRole role, AccessibilityActionRequest request) { var done = host.PerformAccessibilityAction(host.Find(role)!.Id, request); host.RenderFrame(); return done; }
            return Join(Do(AccessibilityRole.Button, new(AccessibilityAction.Activate)), clicks, Do(AccessibilityRole.TextInput, AccessibilityActionRequest.SetValue("new")), changed, Do(AccessibilityRole.TextInput, new(AccessibilityAction.Focus)), field.IsFocused,
                Do(AccessibilityRole.TextInput, AccessibilityActionRequest.SetSelection(1, 2)), host.Input.Editor!.Value.SelectionStart, Do(AccessibilityRole.TextInput, new(AccessibilityAction.Blur)), field.IsFocused, Do(AccessibilityRole.Button, new(AccessibilityAction.Expand)));
        }),
        ("own-actions", () =>
        {
            var log = "";
            var host = Show(() => new Button(() => log += "click ") { AccessibilityRole = AccessibilityRole.ComboBox, Accessibility = new Accessibility { Actions = [AccessibilityAction.Expand], OnAction = request => { log += $"{request.Action} "; return request.Action == AccessibilityAction.Expand; } } });
            var id = host.Find(AccessibilityRole.ComboBox)!.Id;
            return Join(host.PerformAccessibilityAction(id, new(AccessibilityAction.Expand)), host.PerformAccessibilityAction(id, new(AccessibilityAction.Activate)), log.TrimEnd());
        }),
        ("scroll-numbers", () =>
        {
            var box = new ElementHandle();
            var host = Show(() => new Container(new Container { Height = 500, FlexShrink = 0 }) { Handle = box, Width = 100, Height = 100, OverflowY = Overflow.Scroll, AccessibilityRole = AccessibilityRole.List });
            host.PerformAccessibilityAction(host.Find(AccessibilityRole.List)!.Id, AccessibilityActionRequest.Scroll(0, 50));
            Frames(host, 60);
            var info = host.Find(AccessibilityRole.List)!.ScrollInfo!.Value;
            return Join(N(box.ScrollOffset.Y), N(info.Y), N(info.MaximumY), N(info.ViewportHeight));
        }),
        ("bounds", () =>
        {
            var node = Node(new Container(new Container { AccessibilityRole = AccessibilityRole.Image, Width = 100, Height = 100, FlexShrink = 0 }) { AccessibilityRole = AccessibilityRole.Group, Width = 50, Height = 50, Overflow = Overflow.Hidden }).Children[0];
            return Join(N(node.Bounds.Width), N(node.VisibleBounds!.Value.Width));
        }),
        ("hit-test", () =>
        {
            var host = Show(() => new Column(new Button { Width = 50, Height = 50 }, new Text("a") { Height = 50 }));
            return Join(host.AccessibilityHitTest(10, 10) == host.Find(AccessibilityRole.Button)!.Id, AccessibilityHost.HitTest(host.Window!, 5, 60) == host.Find(AccessibilityRole.Text)!.Id);
        }),
        ("tree-changes", () =>
        {
            var text = new State<string>("a");
            var adapter = new Tree();
            var host = Show(() => new Text(text.Value));
            AccessibilityHost.SetAdapter(host.Window!, adapter);
            host.RenderFrame();
            var version = adapter.Last!.Version;
            var id = host.Find(AccessibilityRole.Text)!.Id;
            text.Value = "b";
            host.RenderFrame();
            return Join(adapter.Last.Version > version, host.Find(AccessibilityRole.Text)!.Id == id, Shown(host), AccessibilityHost.GetAdapter(host.Window!) == adapter);
        }),
        ("modal-hides-the-rest", () =>
        {
            var host = Show(() => new Column(new Button { AccessibilityName = "back" }, new Container(new Button { AccessibilityName = "front" }) { FocusScope = new FocusScopeOptions(true) }));
            Frames(host, 2);
            return Join(host.Find(AccessibilityRole.Button, "back") is null, host.Find(AccessibilityRole.Button, "front") is not null);
        }),
        ("editor-metadata", () =>
        {
            var host = Show(() => new TextEditor(new TextEditorController("one\ntwo")) { AutoFocus = true, Height = 50, ReadOnly = true });
            host.RenderFrame();
            var node = host.Find(AccessibilityRole.TextEditor)!;
            return Join(node.TextSnapshot!.LineCount, node.SelectionStart, node.SelectionLength, node.Caret, node.Multiline, node.ReadOnly, node.Focused);
        }),
        ("attach-to-an-element", () => { var target = new ElementHandle(); var node = Node(Accessibility.Attach(new Container(new Button { Handle = target }) { AccessibilityRole = AccessibilityRole.Group }, target, required: true, invalid: true)).Children[0]; return Join(node.Role, node.Required, node.Invalid); }),
        ("request-checks", () => Join(Error(() => new AccessibilityActionRequest(AccessibilityAction.SetValue)), AccessibilityActionRequest.SetValue("a").Value, AccessibilityActionRequest.Scroll(1, 2).ScrollY, AccessibilityActionRequest.SetSelection(1, 2, 3).SelectionCaret)),
    ];

    private sealed class Tree : AccessibilityAdapter
    {
        public AccessibilityTree? Last;

        public void Update(AccessibilityTree tree) => Last = tree;
    }
}
