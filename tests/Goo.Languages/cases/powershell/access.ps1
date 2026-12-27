using namespace System.Collections.Generic
using namespace Goo
using namespace Goo.Embedding

class Tree : Goo.Embedding.AccessibilityAdapter {
    [AccessibilityTree] $Last

    [void] Update([AccessibilityTree] $tree) { $this.Last = $tree }
}

function Node($nodeContent) {
    $adapter = [Tree]::new()
    $window = Show { Nest ([Container]@{ AccessibilityRole = 'Group' }) $nodeContent }
    [AccessibilityHost]::SetAdapter($window.Window, $adapter)
    $window.RenderFrame()
    $adapter.Last.Root.Children[0]
}

[ordered]@{
    'roles-by-default' = {
        $list = [Virtual]::new(3, 20, { [Text]::new('a') })
        $list.Height = 50
        $elements = [Text]::new('a'), [Button]::new(), [TextEntry]::new(), [TextEditor]::new([TextEditorController]::new()), [Image]::new((Fill ([Color]::White))), [Container]@{ Focusable = $true }, [Container]@{ OnClick = { } },
            (Nest ([Container]@{ Height = 50; Overflow = 'Scroll' }) ([Container]@{ Height = 900; FlexShrink = 0 })), $list
        foreach ($element in $elements) { (Node $element).Role }
    }
    'name-of-a-button' = {
        (Node ([Button]::new([Text]::new('Save')))).Name
        (Node (Nest ([Button]@{ AccessibilityName = 'Store' }) ([Text]::new('Save')))).Name
    }
    'role-none-keeps-the-children' = { (Node (Nest ([Button]@{ AccessibilityRole = 'None' }) ([Text]::new('a')))).Role }
    'states' = {
        $states = [Accessibility]@{
            Description = 'text'; Checked = 'Mixed'; Expanded = $true; Selected = $true; Level = 2; PositionInSet = 3; SizeOfSet = 9
            Busy = $true; Required = $true; Invalid = $false; HasPopup = $true; Live = 'Polite'; Atomic = $true
        }
        $node = Node ([Container]@{ AccessibilityRole = 'TreeItem'; AccessibilityName = 'name'; Accessibility = $states })
        $node.Role, $node.Name, $node.Description, $node.Checked, $node.Expanded, $node.Selected, $node.Level, $node.PositionInSet, $node.SizeOfSet
        $node.Busy, $node.Required, $node.Invalid, $node.HasPopup, $node.Live, $node.Atomic
    }
    'range-and-orientation' = {
        $node = Node ([Container]@{ AccessibilityRole = 'Slider'; Accessibility = [Accessibility]@{ Range = [AccessibilityValue]::new(5, 0, 10, 'five'); Orientation = 'Vertical' } })
        $node.ValueNow, $node.ValueMinimum, $node.ValueMaximum, $node.ValueText, $node.Orientation
    }
    'grid-numbers' = {
        $cell = [Container]@{ AccessibilityRole = 'GridCell'; Accessibility = [Accessibility]@{ RowIndex = 1; ColumnIndex = 2 } }
        $node = Node (Nest ([Container]@{ AccessibilityRole = 'Grid'; Accessibility = [Accessibility]@{ RowCount = 5; ColumnCount = 6 } }) $cell)
        $node.RowCount, $node.ColumnCount, $node.Children[0].RowIndex, $node.Children[0].ColumnIndex
    }
    'hidden-subtree' = {
        $hidden = Nest ([Container]@{ Accessibility = [Accessibility]@{ Hidden = $true } }) ([Button]::new())
        (Node (Nest ([Container]@{ AccessibilityRole = 'Group' }) $hidden ([Text]::new('a')))).Children.Count
    }
    'links-between-elements' = {
        $label, $help = Handles 2
        $relationships = [AccessibilityRelationships]@{ LabelledBy = [ElementHandle[]] $label; DescribedBy = [ElementHandle[]]($help, [ElementHandle]::new()) }
        $node = Node (Nest ([Container]@{ AccessibilityRole = 'Group' }) ([Text]@{ Content = 'label'; Handle = $label }) ([Text]@{ Content = 'help'; Handle = $help }) ([Button]@{ Accessibility = [Accessibility]@{ Relationships = $relationships } }))
        $links = $node.Children[2].Relationships
        ($links.LabelledBy[0] -eq $node.Children[0].Id -and $links.LabelledBy.Count -eq 1), $links.DescribedBy.Count, $links.Controls.Count
    }
    'actions-of-the-elements' = {
        $s = @{ Clicks = 0; Changed = '' }
        $field = [ElementHandle]::new()
        $window = Show { , [Column]::new([Button]@{ OnClick = { $s.Clicks++ }; Height = 20 }, [TextEntry]@{ Handle = $field; DefaultValue = 'a'; OnChange = { param($value) $s.Changed = $value } }) }
        $do = { param($role, $request) $window.PerformAccessibilityAction($window.Find($role).Id, $request); $window.RenderFrame() }
        & $do 'Button' ([AccessibilityActionRequest]::new('Activate'))
        $s.Clicks
        & $do 'TextInput' ([AccessibilityActionRequest]::SetValue('new'))
        $s.Changed
        & $do 'TextInput' ([AccessibilityActionRequest]::new('Focus'))
        $field.IsFocused
        & $do 'TextInput' ([AccessibilityActionRequest]::SetSelection(1, 2))
        $window.Input.Editor.SelectionStart
        & $do 'TextInput' ([AccessibilityActionRequest]::new('Blur'))
        $field.IsFocused
        & $do 'Button' ([AccessibilityActionRequest]::new('Expand'))
    }
    'own-actions' = {
        $log = [List[string]]::new()
        $actions = [Accessibility]@{ Actions = [AccessibilityAction[]] 'Expand'; OnAction = { param($request) $log.Add($request.Action); $request.Action -eq 'Expand' } }
        $window = Show { , [Button]@{ OnClick = { $log.Add('click') }; AccessibilityRole = 'ComboBox'; Accessibility = $actions } }
        $id = $window.Find('ComboBox').Id
        $window.PerformAccessibilityAction($id, [AccessibilityActionRequest]::new('Expand')), $window.PerformAccessibilityAction($id, [AccessibilityActionRequest]::new('Activate'))
        $log
    }
    'scroll-numbers' = {
        $box = [ElementHandle]::new()
        $window = Show { Nest ([Container]@{ Handle = $box; Width = 100; Height = 100; OverflowY = 'Scroll'; AccessibilityRole = 'List' }) ([Container]@{ Height = 500; FlexShrink = 0 }) }
        $null = $window.PerformAccessibilityAction($window.Find('List').Id, [AccessibilityActionRequest]::Scroll(0, 50))
        Frames $window 60
        $info = $window.Find('List').ScrollInfo
        N $box.ScrollOffset.Y $info.Y $info.MaximumY $info.ViewportHeight
    }
    'bounds' = {
        $node = (Node (Nest ([Container]@{ AccessibilityRole = 'Group'; Width = 50; Height = 50; Overflow = 'Hidden' }) ([Container]@{ AccessibilityRole = 'Image'; Width = 100; Height = 100; FlexShrink = 0 }))).Children[0]
        N $node.Bounds.Width $node.VisibleBounds.Width
    }
    'hit-test' = {
        $window = Show { , [Column]::new([Button]@{ Width = 50; Height = 50 }, [Text]@{ Content = 'a'; Height = 50 }) }
        ($window.AccessibilityHitTest(10, 10) -eq $window.Find('Button').Id), ([AccessibilityHost]::HitTest($window.Window, 5, 60) -eq $window.Find('Text').Id)
    }
    'tree-changes' = {
        $text = [State[string]]::new('a')
        $adapter = [Tree]::new()
        $window = Show { [Text]::new($text.Value) }
        [AccessibilityHost]::SetAdapter($window.Window, $adapter)
        $window.RenderFrame()
        $version, $id = $adapter.Last.Version, $window.Find('Text').Id
        $text.Value = 'b'
        $window.RenderFrame()
        ($adapter.Last.Version -gt $version), ($window.Find('Text').Id -eq $id), (Shown $window), ([AccessibilityHost]::GetAdapter($window.Window) -eq $adapter)
    }
    'modal-hides-the-rest' = {
        $window = Show { , [Column]::new([Button]@{ AccessibilityName = 'back' }, (Nest ([Container]@{ FocusScope = [FocusScopeOptions]::new($true) }) ([Button]@{ AccessibilityName = 'front' }))) }
        Frames $window 2
        ($null -eq $window.Find('Button', 'back')), ($null -ne $window.Find('Button', 'front'))
    }
    'editor-metadata' = {
        $window = Show { [TextEditor]@{ Controller = [TextEditorController]::new("one`ntwo"); AutoFocus = $true; Height = 50; ReadOnly = $true } }
        $window.RenderFrame()
        $node = $window.Find('TextEditor')
        $node.TextSnapshot.LineCount, $node.SelectionStart, $node.SelectionLength, $node.Caret, $node.Multiline, $node.ReadOnly, $node.Focused
    }
    'attach-to-an-element' = {
        $target = [ElementHandle]::new()
        $group = Nest ([Container]@{ AccessibilityRole = 'Group' }) ([Button]@{ Handle = $target })
        $node = (Node ([Accessibility]::Attach($group, $target, $null, $true, $true))).Children[0]
        $node.Role, $node.Required, $node.Invalid
    }
    'request-checks' = {
        Error { [AccessibilityActionRequest]::new('SetValue') }
        [AccessibilityActionRequest]::SetValue('a').Value, [AccessibilityActionRequest]::Scroll(1, 2).ScrollY, [AccessibilityActionRequest]::SetSelection(1, 2, 3).SelectionCaret
    }
}
