Module Access
    Private Function Node(content As Blob) As AccessibilityNode
        Dim adapter = New Tree()
        Dim host = Show(Function() New Container(content) With {.AccessibilityRole = AccessibilityRole.Group})
        AccessibilityHost.SetAdapter(host.Window, adapter)
        host.RenderFrame()
        Return adapter.Last.Root.Children(0)
    End Function

    Public ReadOnly Cases As (Id As String, Run As Func(Of String))() = {
        ("roles-by-default", Function() String.Join(" ", New Blob() {
            New Text("a"), New Button(), New TextEntry(), New TextEditor(New TextEditorController()), New Image(Fill(Color.White)), New Container With {.Focusable = True}, New Container With {.OnClick = Sub() Return},
            New Container(New Container With {.Height = 900, .FlexShrink = 0}) With {.Height = 50, .Overflow = Overflow.Scroll}, New Virtual(3, 20, Function(i) New Text("a")) With {.Height = 50}
        }.Select(Function(content) Node(content).Role))),
        ("name-of-a-button", Function() Join(Node(New Button(New Text("Save"))).Name, Node(New Button(New Text("Save")) With {.AccessibilityName = "Store"}).Name)),
        ("role-none-keeps-the-children", Function() Join(Node(New Button(New Text("a")) With {.AccessibilityRole = AccessibilityRole.None}).Role)),
        ("states", Function()
            Dim item = Node(New Container With {
                .AccessibilityRole = AccessibilityRole.TreeItem, .AccessibilityName = "name",
                .Accessibility = New Accessibility With {.Description = "text", .Checked = AccessibilityChecked.Mixed, .Expanded = True, .Selected = True, .Level = 2, .PositionInSet = 3, .SizeOfSet = 9, .Busy = True, .Required = True, .Invalid = False, .HasPopup = True, .Live = AccessibilityLive.Polite, .Atomic = True}
            })
            Return Join(item.Role, item.Name, item.Description, item.Checked, item.Expanded, item.Selected, item.Level, item.PositionInSet, item.SizeOfSet, item.Busy, item.Required, item.Invalid, item.HasPopup, item.Live, item.Atomic)
        End Function),
        ("range-and-orientation", Function()
            Dim slider = Node(New Container With {.AccessibilityRole = AccessibilityRole.Slider, .Accessibility = New Accessibility With {.Range = New AccessibilityValue(5, 0, 10, "five"), .Orientation = AccessibilityOrientation.Vertical}})
            Return Join(slider.ValueNow, slider.ValueMinimum, slider.ValueMaximum, slider.ValueText, slider.Orientation)
        End Function),
        ("grid-numbers", Function()
            Dim table = Node(New Container(New Container With {.AccessibilityRole = AccessibilityRole.GridCell, .Accessibility = New Accessibility With {.RowIndex = 1, .ColumnIndex = 2}}) With {.AccessibilityRole = AccessibilityRole.Grid, .Accessibility = New Accessibility With {.RowCount = 5, .ColumnCount = 6}})
            Return Join(table.RowCount, table.ColumnCount, table.Children(0).RowIndex, table.Children(0).ColumnIndex)
        End Function),
        ("hidden-subtree", Function() Join(Node(New Container(New Container(New Button()) With {.Accessibility = New Accessibility With {.Hidden = True}}, New Text("a")) With {.AccessibilityRole = AccessibilityRole.Group}).Children.Count)),
        ("links-between-elements", Function()
            Dim label, help As New ElementHandle()
            Dim group = Node(New Container(
                New Text("label") With {.Handle = label}, New Text("help") With {.Handle = help},
                New Button With {.Accessibility = New Accessibility With {.Relationships = New AccessibilityRelationships With {.LabelledBy = {label}, .DescribedBy = {help, New ElementHandle()}}}}) With {.AccessibilityRole = AccessibilityRole.Group})
            Dim links = group.Children(2).Relationships
            Return Join(links.LabelledBy.Single() = group.Children(0).Id, links.DescribedBy.Count, links.Controls.Count)
        End Function),
        ("actions-of-the-elements", Function()
            Dim clicks = 0
            Dim field = New ElementHandle()
            Dim changed = ""
            Dim host = Show(Function() New Column(New Button(Sub() clicks += 1) With {.Height = 20}, New TextEntry With {.Handle = field, .DefaultValue = "a", .OnChange = Sub(value) changed = value}))
            Dim ask = Function(role As AccessibilityRole, request As AccessibilityActionRequest)
                Dim done = host.PerformAccessibilityAction(host.Find(role).Id, request)
                host.RenderFrame()
                Return done
            End Function
            Return Join(ask(AccessibilityRole.Button, New AccessibilityActionRequest(AccessibilityAction.Activate)), clicks, ask(AccessibilityRole.TextInput, AccessibilityActionRequest.SetValue("new")), changed,
                ask(AccessibilityRole.TextInput, New AccessibilityActionRequest(AccessibilityAction.Focus)), field.IsFocused, ask(AccessibilityRole.TextInput, AccessibilityActionRequest.SetSelection(1, 2)), host.Input.Editor.Value.SelectionStart,
                ask(AccessibilityRole.TextInput, New AccessibilityActionRequest(AccessibilityAction.Blur)), field.IsFocused, ask(AccessibilityRole.Button, New AccessibilityActionRequest(AccessibilityAction.Expand)))
        End Function),
        ("own-actions", Function()
            Dim log = ""
            Dim answer = Function(request As AccessibilityActionRequest)
                log &= $"{request.Action} "
                Return request.Action = AccessibilityAction.Expand
            End Function
            Dim host = Show(Function() New Button(Sub() log &= "click ") With {.AccessibilityRole = AccessibilityRole.ComboBox, .Accessibility = New Accessibility With {.Actions = {AccessibilityAction.Expand}, .OnAction = answer}})
            Dim id = host.Find(AccessibilityRole.ComboBox).Id
            Return Join(host.PerformAccessibilityAction(id, New AccessibilityActionRequest(AccessibilityAction.Expand)), host.PerformAccessibilityAction(id, New AccessibilityActionRequest(AccessibilityAction.Activate)), log.TrimEnd())
        End Function),
        ("scroll-numbers", Function()
            Dim box = New ElementHandle()
            Dim host = Show(Function() New Container(New Container With {.Height = 500, .FlexShrink = 0}) With {.Handle = box, .Width = 100, .Height = 100, .OverflowY = Overflow.Scroll, .AccessibilityRole = AccessibilityRole.List})
            host.PerformAccessibilityAction(host.Find(AccessibilityRole.List).Id, AccessibilityActionRequest.Scroll(0, 50))
            Frames(host, 60)
            Dim info = host.Find(AccessibilityRole.List).ScrollInfo.Value
            Return Join(N(box.ScrollOffset.Y), N(info.Y), N(info.MaximumY), N(info.ViewportHeight))
        End Function),
        ("bounds", Function()
            Dim picture = Node(New Container(New Container With {.AccessibilityRole = AccessibilityRole.Image, .Width = 100, .Height = 100, .FlexShrink = 0}) With {.AccessibilityRole = AccessibilityRole.Group, .Width = 50, .Height = 50, .Overflow = Overflow.Hidden}).Children(0)
            Return Join(N(picture.Bounds.Width), N(picture.VisibleBounds.Value.Width))
        End Function),
        ("hit-test", Function()
            Dim host = Show(Function() New Column(New Button With {.Width = 50, .Height = 50}, New Text("a") With {.Height = 50}))
            Return Join(host.AccessibilityHitTest(10, 10).Value = host.Find(AccessibilityRole.Button).Id, AccessibilityHost.HitTest(host.Window, 5, 60).Value = host.Find(AccessibilityRole.Text).Id)
        End Function),
        ("tree-changes", Function()
            Dim words = New State(Of String)("a")
            Dim adapter = New Tree()
            Dim host = Show(Function() New Text(words.Value))
            AccessibilityHost.SetAdapter(host.Window, adapter)
            host.RenderFrame()
            Dim version = adapter.Last.Version
            Dim id = host.Find(AccessibilityRole.Text).Id
            words.Value = "b"
            host.RenderFrame()
            Return Join(adapter.Last.Version > version, host.Find(AccessibilityRole.Text).Id = id, Shown(host), AccessibilityHost.GetAdapter(host.Window) Is adapter)
        End Function),
        ("modal-hides-the-rest", Function()
            Dim host = Show(Function() New Column(New Button With {.AccessibilityName = "back"}, New Container(New Button With {.AccessibilityName = "front"}) With {.FocusScope = New FocusScopeOptions(True)}))
            Frames(host, 2)
            Return Join(host.Find(AccessibilityRole.Button, "back") Is Nothing, host.Find(AccessibilityRole.Button, "front") IsNot Nothing)
        End Function),
        ("editor-metadata", Function()
            Dim host = Show(Function() New TextEditor(New TextEditorController($"one{vbLf}two")) With {.AutoFocus = True, .Height = 50, .ReadOnly = True})
            host.RenderFrame()
            Dim editor = host.Find(AccessibilityRole.TextEditor)
            Return Join(editor.TextSnapshot.LineCount, editor.SelectionStart, editor.SelectionLength, editor.Caret, editor.Multiline, editor.ReadOnly, editor.Focused)
        End Function),
        ("attach-to-an-element", Function()
            Dim target = New ElementHandle()
            Dim button = Node(Accessibility.Attach(New Container(New Button With {.Handle = target}) With {.AccessibilityRole = AccessibilityRole.Group}, target, required:=True, invalid:=True)).Children(0)
            Return Join(button.Role, button.Required, button.Invalid)
        End Function),
        ("request-checks", Function() Join(ErrorOf(Function() New AccessibilityActionRequest(AccessibilityAction.SetValue)), AccessibilityActionRequest.SetValue("a").Value, AccessibilityActionRequest.Scroll(1, 2).ScrollY, AccessibilityActionRequest.SetSelection(1, 2, 3).SelectionCaret))
    }

    Private NotInheritable Class Tree
        Implements AccessibilityAdapter

        Public Last As AccessibilityTree

        Public Sub Update(tree As AccessibilityTree) Implements AccessibilityAdapter.Update
            Last = tree
        End Sub
    End Class
End Module
