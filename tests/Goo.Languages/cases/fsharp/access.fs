module Access

open System
open System.Collections.Generic
open Goo
open Goo.Embedding
open type Kit

type Tree() =
    member val Last: AccessibilityTree = null with get, set
    interface AccessibilityAdapter with
        member this.Update tree = this.Last <- tree

let node (build: Blob) =
    let adapter = Tree()
    let host = Show(fun () -> Container(build, AccessibilityRole = AccessibilityRole.Group))
    AccessibilityHost.SetAdapter(host.Window, adapter)
    host.RenderFrame()
    adapter.Last.Root.Children[0]

let cases : (string * (unit -> string)) list = [
    "roles-by-default", fun () ->
        let blobs: Blob list =
            [ Text "a"
              Button()
              TextEntry()
              TextEditor(new TextEditorController())
              Image(Fill Color.White)
              Container(Focusable = true)
              Container(OnClick = ignore)
              Container(Container(Height = 900, FlexShrink = 0), Height = 50, Overflow = Overflow.Scroll)
              Virtual(3, 20.0, (fun _ -> Text "a" :> Blob), Height = 50) ]
        String.Join(" ", [ for blob in blobs -> (node blob).Role ])
    "name-of-a-button", fun () -> Join((node (Button(Text "Save"))).Name, (node (Button(Text "Save", AccessibilityName = "Store"))).Name)
    "role-none-keeps-the-children", fun () -> Join((node (Button(Text "a", AccessibilityRole = AccessibilityRole.None))).Role)
    "states", fun () ->
        let accessibility =
            Accessibility(
                Description = "text",
                Checked = AccessibilityChecked.Mixed,
                Expanded = true,
                Selected = true,
                Level = 2,
                PositionInSet = 3,
                SizeOfSet = 9,
                Busy = true,
                Required = true,
                Invalid = false,
                HasPopup = true,
                Live = AccessibilityLive.Polite,
                Atomic = true)
        let node = node (Container(AccessibilityRole = AccessibilityRole.TreeItem, AccessibilityName = "name", Accessibility = accessibility))
        Join(node.Role, node.Name, node.Description, node.Checked, node.Expanded, node.Selected, node.Level, node.PositionInSet, node.SizeOfSet, node.Busy, node.Required, node.Invalid, node.HasPopup, node.Live, node.Atomic)
    "range-and-orientation", fun () ->
        let accessibility = Accessibility(Range = AccessibilityValue(5, 0, 10, "five"), Orientation = AccessibilityOrientation.Vertical)
        let node = node (Container(AccessibilityRole = AccessibilityRole.Slider, Accessibility = accessibility))
        Join(node.ValueNow, node.ValueMinimum, node.ValueMaximum, node.ValueText, node.Orientation)
    "grid-numbers", fun () ->
        let cell = Container(AccessibilityRole = AccessibilityRole.GridCell, Accessibility = Accessibility(RowIndex = 1, ColumnIndex = 2))
        let node = node (Container(cell, AccessibilityRole = AccessibilityRole.Grid, Accessibility = Accessibility(RowCount = 5, ColumnCount = 6)))
        Join(node.RowCount, node.ColumnCount, node.Children[0].RowIndex, node.Children[0].ColumnIndex)
    "hidden-subtree", fun () ->
        let node = node (Container(Container(Button(), Accessibility = Accessibility(Hidden = true)), Text "a", AccessibilityRole = AccessibilityRole.Group))
        Join node.Children.Count
    "links-between-elements", fun () ->
        let label, help = ElementHandle(), ElementHandle()
        let relationships = AccessibilityRelationships(LabelledBy = [| label |], DescribedBy = [| help; ElementHandle() |])
        let node =
            node (Container(Text("label", Handle = label), Text("help", Handle = help), Button(Accessibility = Accessibility(Relationships = relationships)), AccessibilityRole = AccessibilityRole.Group))
        let links = node.Children[2].Relationships
        Join((Seq.exactlyOne links.LabelledBy = node.Children[0].Id), links.DescribedBy.Count, links.Controls.Count)
    "actions-of-the-elements", fun () ->
        let clicks = ref 0
        let field = ElementHandle()
        let changed = ref ""
        let host = Show(fun () ->
            Column(
                Button((fun () -> clicks.Value <- clicks.Value + 1), Height = 20),
                TextEntry(Handle = field, DefaultValue = "a", OnChange = (fun value -> changed.Value <- value))))
        let act role request =
            let accepted = host.PerformAccessibilityAction(host.Find(role).Id, request)
            host.RenderFrame()
            accepted
        let button, input = act AccessibilityRole.Button, act AccessibilityRole.TextInput
        Join(button (AccessibilityActionRequest AccessibilityAction.Activate), clicks.Value, input (AccessibilityActionRequest.SetValue "new"), changed.Value,
            input (AccessibilityActionRequest AccessibilityAction.Focus), field.IsFocused, input (AccessibilityActionRequest.SetSelection(1, 2)), host.Input.Editor.Value.SelectionStart,
            input (AccessibilityActionRequest AccessibilityAction.Blur), field.IsFocused, button (AccessibilityActionRequest AccessibilityAction.Expand))
    "own-actions", fun () ->
        let log = List<string>()
        let act (request: AccessibilityActionRequest) =
            log.Add $"{request.Action}"
            request.Action = AccessibilityAction.Expand
        let accessibility = Accessibility(Actions = [| AccessibilityAction.Expand |], OnAction = act)
        let host = Show(fun () -> Button((fun () -> log.Add "click"), AccessibilityRole = AccessibilityRole.ComboBox, Accessibility = accessibility))
        let id = host.Find(AccessibilityRole.ComboBox).Id
        Join(host.PerformAccessibilityAction(id, AccessibilityActionRequest AccessibilityAction.Expand), host.PerformAccessibilityAction(id, AccessibilityActionRequest AccessibilityAction.Activate), String.Join(" ", log))
    "scroll-numbers", fun () ->
        let box = ElementHandle()
        let host = Show(fun () ->
            Container(Container(Height = 500, FlexShrink = 0), Handle = box, Width = 100, Height = 100, OverflowY = Overflow.Scroll, AccessibilityRole = AccessibilityRole.List))
        host.PerformAccessibilityAction(host.Find(AccessibilityRole.List).Id, AccessibilityActionRequest.Scroll(0, 50)) |> ignore
        Frames(host, 60)
        let info = host.Find(AccessibilityRole.List).ScrollInfo.Value
        Join(N box.ScrollOffset.Y, N info.Y, N info.MaximumY, N info.ViewportHeight)
    "bounds", fun () ->
        let picture = Container(AccessibilityRole = AccessibilityRole.Image, Width = 100, Height = 100, FlexShrink = 0)
        let node = (node (Container(picture, AccessibilityRole = AccessibilityRole.Group, Width = 50, Height = 50, Overflow = Overflow.Hidden))).Children[0]
        Join(N node.Bounds.Width, N node.VisibleBounds.Value.Width)
    "hit-test", fun () ->
        let host = Show(fun () -> Column(Button(Width = 50, Height = 50), Text("a", Height = 50)))
        Join((host.AccessibilityHitTest(10, 10) = Nullable(host.Find(AccessibilityRole.Button).Id)), (AccessibilityHost.HitTest(host.Window, 5, 60) = Nullable(host.Find(AccessibilityRole.Text).Id)))
    "tree-changes", fun () ->
        let text = State<string> "a"
        let adapter = Tree()
        let host = Show(fun () -> Text text.Value)
        AccessibilityHost.SetAdapter(host.Window, adapter)
        host.RenderFrame()
        let version = adapter.Last.Version
        let id = host.Find(AccessibilityRole.Text).Id
        text.Value <- "b"
        host.RenderFrame()
        Join(adapter.Last.Version > version, (host.Find(AccessibilityRole.Text).Id = id), Shown host, (AccessibilityHost.GetAdapter host.Window = adapter))
    "modal-hides-the-rest", fun () ->
        let host = Show(fun () -> Column(Button(AccessibilityName = "back"), Container(Button(AccessibilityName = "front"), FocusScope = FocusScopeOptions true)))
        Frames(host, 2)
        Join(isNull (host.Find(AccessibilityRole.Button, "back")), not (isNull (host.Find(AccessibilityRole.Button, "front"))))
    "editor-metadata", fun () ->
        let host = Show(fun () -> TextEditor(new TextEditorController("one\ntwo"), AutoFocus = true, Height = 50, ReadOnly = true))
        host.RenderFrame()
        let node = host.Find AccessibilityRole.TextEditor
        Join(node.TextSnapshot.LineCount, node.SelectionStart, node.SelectionLength, node.Caret, node.Multiline, node.ReadOnly, node.Focused)
    "attach-to-an-element", fun () ->
        let target = ElementHandle()
        let group = Container(Button(Handle = target), AccessibilityRole = AccessibilityRole.Group)
        let node = (node (Accessibility.Attach(group, target, required = true, invalid = true))).Children[0]
        Join(node.Role, node.Required, node.Invalid)
    "request-checks", fun () ->
        Join(Error(fun () -> AccessibilityActionRequest AccessibilityAction.SetValue), AccessibilityActionRequest.SetValue("a").Value, AccessibilityActionRequest.Scroll(1, 2).ScrollY, AccessibilityActionRequest.SetSelection(1, 2, 3).SelectionCaret)
]
