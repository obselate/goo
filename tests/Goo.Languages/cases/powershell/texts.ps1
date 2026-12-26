using namespace System
using namespace System.Collections.Generic
using namespace System.IO
using namespace System.Linq
using namespace Goo

function Make($textContent, $textValues = @{}) { [Text](@{ Content = $textContent; FontFamily = 'Test'; FontSize = 20 } + $textValues) }

function SizeOf($sizedText, $sizedWidth = 400) {
    $sizedText.Handle = [ElementHandle]::new()
    $null = Show { Nest ([Container]@{ Width = $sizedWidth; AlignItems = 'Start' }) $sizedText }
    (N $sizedText.Handle.BorderBox.Width $sizedText.Handle.BorderBox.Height) -join 'x'
}

# A focused text field and what it reports. The script block sees $window.
function Field($fieldValues, $typing) {
    $reports = [List[string]]::new()
    $window = Show { [TextEntry](@{ AutoFocus = $true; Width = 200; FontFamily = 'Test'; OnChange = { param($value) $reports.Add($value) } } + $fieldValues) }
    $window.RenderFrame()
    $null = & $typing
    $window.RenderFrame()
    $reports -join ' '
    '='
    $field = $window.Input.Editor
    $field.Text, $field.SelectionStart, $field.SelectionEnd
}

# An editor after some commands: its text and selection. The script block sees $editor.
function Edit($startText, $editing, $editorValues = @{}) {
    $editor = [TextEditorController]::new($startText)
    $window = Show { [TextEditor](@{ Controller = $editor; AutoFocus = $true; Width = 300; Height = 200; FontFamily = 'Test'; FontSize = 20 } + $editorValues) }
    $window.RenderFrame()
    $null = & $editing
    $window.RenderFrame()
    $editor.Document.GetText().Replace("`n", '/').Replace("`t", '>'), $editor.Selection.Anchor.Offset, $editor.Selection.Active.Offset
}

function Run($runEditor) { foreach ($command in $args) { $null = $runEditor.Execute([TextCommand]::new($command)) } }

[ordered]@{
    'text-size' = {
        SizeOf (Make 'word')
        SizeOf (Make '')
        SizeOf (Make "one`ntwo")
        SizeOf ([Text]@{ Content = 'word'; FontFamily = 'Test'; FontSize = 40 })
    }
    'text-line-height' = {
        SizeOf (Make 'a' @{ LineHeight = 2 })
        SizeOf (Make "a`nb" @{ LineHeight = 1 })
    }
    'text-spacing' = {
        SizeOf (Make 'abcd' @{ LetterSpacing = 5 })
        SizeOf (Make 'abcd')
    }
    'text-wraps' = {
        SizeOf (Make 'one two three four')
        SizeOf (Make 'one two three four') 80
        (SizeOf (Make 'one two three four' @{ TextWrap = 'NoWrap' }) 80).Split('x')[1]
    }
    'text-long-word' = { SizeOf (Make 'abcdefghijklmnopqrstuvwxyz') 80 }
    'text-line-limit' = {
        SizeOf (Make 'one two three four' @{ TextMaxLines = 2 }) 80
        SizeOf (Make 'one two three four' @{ TextMaxLines = 1; TextTrimming = 'Ellipsis' }) 80
    }
    'text-same-width-as-measured' = {
        $box = [ElementHandle]::new()
        $style = [Style]@{ FontFamily = 'Test'; FontSize = 20 }
        $null = Show { Nest ([Container]@{ AlignItems = 'Start' }) (Make 'Measured text' @{ Handle = $box }) }
        ([Text]::Measure('Measured text', $style).Width -eq $box.BorderBox.Width), (N ([Text]::Measure('one two three', $style, 60).Height / [Text]::Measure('one', $style).Height))
    }
    'text-align' = {
        foreach ($align in 'Left', 'Center', 'Right', 'Start', 'End') {
            $box = [ElementHandle]::new()
            $null = Show { Make 'ab' @{ Handle = $box; Width = 200; TextAlign = $align } }
            N ([Math]::Round($box.GetTextRangeRects([TextRange]::new(0, 2))[0].X))
        }
    }
    'text-transform' = {
        $width = { param($text, $change) SizeOf (Make $text @{ TextTransform = $change }) }
        (& $width 'abc' 'Uppercase') -eq (& $width 'ABC' 'None')
        (& $width 'ABC' 'Lowercase') -eq (& $width 'abc' 'None')
        (& $width 'abc' 'None') -eq (& $width 'ABC' 'None')
    }
    'text-weight-and-spans' = {
        $plain = SizeOf (Make 'wide')
        $heavy, $light = [Text]::new('wi', [TextSpan]::new('de', [Style]@{ FontWeight = 900 })), [Text]::new('wi', [TextSpan]::new('de'))
        foreach ($text in $heavy, $light) { $text.FontFamily, $text.FontSize = 'Test', 20 }
        ((SizeOf (Make 'wide' @{ FontWeight = 900 })) -ne $plain), ((SizeOf $heavy) -ne $plain), ((SizeOf $light) -eq $plain)
    }
    'text-positions' = {
        $box = [ElementHandle]::new()
        $null = Show { Nest ([Container]@{ Padding = 10; AlignItems = 'Start' }) (Make 'one two' @{ Handle = $box }) }
        $start, $end = $box.GetTextCaretRect(0), $box.GetTextCaretRect(7)
        N $start.X $box.GetTextCaretRect(0, 'Element').X
        ([Math]::Abs($end.X - $box.RawBorderBox.Right) -lt 1), $box.GetTextPositionAt([Point]::new($start.X, 15)).Offset, $box.GetTextPositionAt([Point]::new(390, 15)).Offset, $box.GetTextRangeRects([TextRange]::new(0, 7)).Count
    }
    'text-rects-over-lines' = {
        $box = [ElementHandle]::new()
        $null = Show { Nest ([Container]@{ Width = 80 }) (Make 'one two three four' @{ Handle = $box }) }
        $box.GetTextRangeRects([TextRange]::new(0, 18)).Count
    }
    'text-color-and-decoration' = {
        $dark = {
            param($values)
            $pixels = (Show { Nest ([Container]@{ Width = 100; Height = 40; BackgroundColor = [Color]::White }) (Make 'lllll' $values) }).Capture().Pixels
            $count = 0
            for ($i = 0; $i -lt $pixels.Length; $i += 4) { if ($pixels[$i] -lt 128) { $count++ } }
            $count
        }
        $black, $white = [Color]::Black, [Color]::White
        $plain = & $dark @{ Color = $black }
        $plain -gt 0
        (& $dark @{ Color = $black; TextDecoration = 'Underline' }) -gt $plain
        & $dark @{ Color = $white }
        (& $dark @{ Color = $white; TextShadow = [TextShadow]::new(2, 2, 0, $black) }) -gt 0
        (& $dark @{ Color = $white; TextStrokeColor = $black; TextStrokeWidth = 2 }) -gt 0
    }
    'text-span-background' = {
        $text = [Text]::new([TextSpan]::new('  ', [Style]@{ BackgroundColor = $red }), '  ')
        $text.FontFamily, $text.FontSize = 'Test', 40
        $picture = (Show { Nest ([Container]@{ Width = 200; Height = 60; BackgroundColor = [Color]::White }) $text }).Capture()
        Pixel $picture 4 20
        Pixel $picture 150 20
    }
    'text-link' = {
        $s = @{ Clicks = 0 }
        $window = Show {
            $text = [Text]::new('go ', [TextSpan]::new('here', $null, [Action] { $s.Clicks++ }))
            $text.FontFamily, $text.FontSize = 'Test', 40
            $text
        }
        Click $window 5 20
        $s.Clicks
        Click $window 90 20
        Press $window Tab
        Press $window Enter
        $s.Clicks, $window.Find('Link').Name
    }
    'text-from-right-to-left' = {
        $box = [ElementHandle]::new()
        $null = Show { Make 'אבג' @{ Handle = $box; Width = 200; Direction = 'RightToLeft' } }
        $box.GetTextCaretRect(0).X -gt $box.GetTextCaretRect(3).X
    }
    'text-with-emoji' = { Edit 'a👨‍👩‍👧b' { Run $editor MoveDocumentEnd MoveLeft DeleteBackward } }
    'font-sources' = {
        $font = [FontSource]::FromMemory('Other', [File]::ReadAllBytes("$PSScriptRoot/../../../Goo.Tests/Assets/VendSans-VariableFont_wght.ttf"), 700, $true)
        $font.IsRegistered
        $font.Register()
        $font.IsRegistered, $font.Family, $font.Weight, $font.Italic
        $font.Dispose()
        $font.IsDisposed, ((Error { [FontSource]::FromPath('None', 'nothing.ttf') }) -ne 'None'), ((Error { [FontSource]::FromMemory('Bad', [byte[]](1, 2, 3)).Register() }) -ne 'None')
    }
    'field-types' = { Field @{} { $window.TypeText('ab') } }
    'field-controlled-value' = { Field @{ Value = 'fixed' } { $window.TypeText('x') } }
    'field-default-value' = { Field @{ DefaultValue = 'start' } { Press $window End; $window.TypeText('!') } }
    'field-keys' = {
        Field @{ DefaultValue = 'one two' } {
            Press $window End
            Press $window Backspace
            Press $window Left ([KeyModifiers]::Shift)
            Press $window Home
            Press $window Delete
            Press $window Right ([KeyModifiers]::Shift)
        }
    }
    'field-undo' = {
        Field @{ DefaultValue = 'a' } {
            Press $window End
            $window.TypeText('b')
            Press $window Z ([KeyModifiers]::Primary)
            Press $window Z ([KeyModifiers]::Primary -bor [KeyModifiers]::Shift)
        }
    }
    'field-select-all' = { Field @{ DefaultValue = 'abc' } { Press $window A ([KeyModifiers]::Primary); $window.TypeText('z') } }
    'field-read-only' = { Field @{ DefaultValue = 'abc'; ReadOnly = $true } { $window.TypeText('z'); Press $window Backspace } }
    'field-submit' = {
        $sent = [List[string]]::new()
        Field @{ DefaultValue = 'abc'; OnSubmit = { param($value) $sent.Add($value) } } { Press $window Enter }
        $sent
    }
    'field-line-breaks' = { Field @{} { $window.Window.Input.Execute([TextCommand]::new('Paste', "a`nb`r`nc")) } }
    'field-password' = {
        $window = Show { [TextEntry]@{ AutoFocus = $true; DefaultValue = 'secret'; Password = $true; Width = 200 } }
        $window.RenderFrame()
        $node = $window.Find('TextInput')
        $node.Value, $node.IsPassword, $window.Input.Editor.IsPassword, $window.Window.Input.Execute([TextCommand]::new('Copy'))
    }
    'field-escape' = {
        $keys = [List[string]]::new()
        $window = Show { Nest ([Container]@{ OnKeyDown = { param($e) $keys.Add($e.Key); $true } }) ([TextEntry]@{ AutoFocus = $true; DefaultValue = 'a' }) }
        $window.RenderFrame()
        $window.TypeText('b')
        Press $window Escape
        $keys
        $window.Input.Editor.Text
    }
    'field-cancel-edit' = {
        $s = @{ Last = '' }
        $window = Show { [TextEntry]@{ AutoFocus = $true; DefaultValue = 'a'; OnChange = { param($value) $s.Last = $value } } }
        $window.RenderFrame()
        $window.TypeText('b')
        $s.Last
        $null = $window.Window.Input.Execute([TextCommand]::new('CancelEdit'))
        $window.RenderFrame()
        $s.Last, ($null -eq $window.Input.Editor)
    }
    'field-composition' = {
        Field @{ DefaultValue = 'x' } {
            Press $window End
            $window.Input.SetComposition('ka', 2, 0)
            $window.RenderFrame()
            $window.Input.CommitText('か')
        }
    }
    'field-double-click' = { Field @{ DefaultValue = 'one two' } { Click $window 5 8; Click $window 5 8 } }
    'field-placeholder' = {
        foreach ($value in '', 'x') {
            $picture = (Show {
                $field = [TextEntry]@{ DefaultValue = $value; Placeholder = '████'; PlaceholderColor = $red; Color = $blue; FontFamily = 'Test'; FontSize = 40; Width = 200 }
                Nest ([Container]@{ Width = 300; Height = 100; BackgroundColor = [Color]::White }) ([Container]::new($field))
            }).Capture()
            $pixels, $reds = $picture.Pixels, 0
            for ($i = 0; $i -lt $pixels.Length; $i += 4) { if ($pixels[$i] -gt 200 -and $pixels[$i + 1] -lt 50) { $reds++ } }
            $reds -gt 0
        }
    }
    'field-options' = {
        $window = Show { [TextEntry]@{ AutoFocus = $true; InputOptions = [TextInputOptions]::new('Email', 'Send', [string[]] 'email') } }
        $window.RenderFrame()
        $options = $window.Input.Editor.InputOptions
        $options.Purpose, $options.EnterAction, $options.AutofillHints[0]
    }
    'editor-moves' = {
        $moves = 'MoveLeft', 'MoveRight', 'MoveUp', 'MoveDown', 'MoveWordLeft', 'MoveWordRight', 'MoveLineStart', 'MoveLineEnd', 'MoveDocumentStart', 'MoveDocumentEnd'
        $offsets = foreach ($move in $moves) { (Edit "one two`nabc def`nxyz uvw" { $editor.Selection = [TextSelection]::new(12, 12); Run $editor $move })[-1] }
        $offsets -join ' | '
    }
    'editor-extends-the-selection' = { Edit 'one two' { $editor.Execute([TextCommand]::new('MoveWordRight', $true)) } }
    'editor-deletes' = {
        $results = foreach ($delete in 'DeleteBackward', 'DeleteForward', 'DeleteWordBackward', 'DeleteWordForward') { (Edit 'one two six' { $editor.Selection = [TextSelection]::new(5, 5); Run $editor $delete }) -join ' ' }
        $results -join ' | '
    }
    'editor-selects' = {
        $results = foreach ($select in 'SelectAll', 'SelectWord', 'SelectLine') { (Edit "one two`nabc" { $editor.Selection = [TextSelection]::new(5, 5); Run $editor $select }) -join ' ' }
        $results -join ' | '
    }
    'editor-undo-and-redo' = {
        Edit 'a' {
            Run $editor MoveDocumentEnd
            $editor.Execute([TextCommand]::Insert('b'))
            $editor.BreakUndoGroup()
            $editor.Execute([TextCommand]::Insert('c'))
            Run $editor Undo Undo Redo
        }
    }
    'editor-indents' = {
        Edit "a`nb" { $editor.Selection = [TextSelection]::new(0, 3); Run $editor Indent }
        Edit 'a' { $editor.UseTabs = $false; $editor.IndentWidth = 2; Run $editor InsertTab }
        Edit "`t`ta" { $editor.Selection = [TextSelection]::new(3, 3); Run $editor Outdent }
    }
    'editor-overwrites' = { Edit 'abc' { Run $editor ToggleOverwrite; $editor.Execute([TextCommand]::Insert('x')) } }
    'editor-read-only' = { Edit 'abc' { $editor.Execute([TextCommand]::Insert('x')); Run $editor Undo Cut } @{ ReadOnly = $true } }
    'editor-command-is-taken' = {
        $s = @{ Taken = $false }
        Edit 'abc' { $s.Taken = $editor.Execute([TextCommand]::Insert('x')) } @{ OnCommand = { param($command) $command.Kind -eq 'Insert' } }
        $s.Taken
    }
    'editor-without-a-window' = {
        $editor = [TextEditorController]::new('abc')
        $editor.IsFocused, $editor.Execute([TextCommand]::Insert('x')), $editor.Document.GetText(), $editor.Execute([TextCommand]::new('Copy')), $editor.Execute([TextCommand]::new('Cut')), $editor.Document.GetText()
    }
    'editor-reports-changes' = {
        $s = @{ Log = '' }
        $report = { param($change) $first = $change.Changes[0]; $s.Log = Join $first.Range.Start $first.Range.Length $first.InsertedText ($change.AfterVersion - $change.BeforeVersion) }
        $null = Edit 'abc' { $editor.Execute([TextCommand]::Insert('xy')) } @{ OnChange = $report }
        $s.Log
    }
    'editor-types-and-splits-lines' = {
        $editor = [TextEditorController]::new()
        $window = Show { [TextEditor]@{ Controller = $editor; AutoFocus = $true; Width = 200; Height = 100 } }
        $window.RenderFrame()
        $window.TypeText('ab')
        Press $window Enter
        $window.TypeText('c')
        Press $window Tab
        $editor.Document.GetText().Replace("`n", '/').Replace("`t", '>')
    }
    'editor-tab-leaves-a-form' = {
        $button = [ElementHandle]::new()
        $window = Show { , [Column]::new([TextEditor]@{ Controller = [TextEditorController]::new(); AutoFocus = $true; AcceptsTab = $false; Height = 50 }, [Button]@{ Handle = $button }) }
        $window.RenderFrame()
        Press $window Tab
        $button.IsFocused
    }
    'editor-scrolls-to-the-caret' = {
        $editor = [TextEditorController]::new(0..199 -join "`n")
        $box = [ElementHandle]::new()
        $window = Show { [TextEditor]@{ Controller = $editor; Handle = $box; AutoFocus = $true; Width = 200; Height = 100; FontFamily = 'Test'; FontSize = 20 } }
        $window.RenderFrame()
        Run $editor MoveDocumentEnd
        Frames $window 60
        $box.IsAtEndY, ($box.ScrollOffset.Y -gt 1000)
    }
    'editor-line-heights' = {
        $a, $b = Handles 2
        $null = Show { Nest ([Container]@{ Width = 300; AlignItems = 'Start' }) (Make "one`ntwo" @{ Handle = $a; LineHeight = 1.5 }) }
        $null = Show { [TextEditor]@{ Controller = [TextEditorController]::new("one`ntwo`nsix"); Handle = $b; Width = 300; Height = 300; FontFamily = 'Test'; FontSize = 20; LineHeight = 1.5 } }
        N $a.BorderBox.Height ($b.GetTextCaretRect(4).Y - $b.GetTextCaretRect(0).Y)
    }
    'editor-layers' = {
        $editor = [TextEditorController]::new('one two three')
        $layer = [TextPresentationLayer]::new($editor.Document)
        $layer.SetStyle('bold', [TextRange]::new(4, 3), [Style]@{ FontWeight = 900 })
        $window = Show { [TextEditor]@{ Controller = $editor; Layers = [TextPresentationLayer[]] $layer; AutoFocus = $true; Width = 300; Height = 100 } }
        $window.RenderFrame()
        $null = $editor.Execute([TextCommand]::Insert('new '))
        $layer.GetStyles()[0].Range.Start, $layer.RemoveStyle('bold'), $layer.RemoveStyle('bold'), $layer.GetStyles().Count
    }
    'editor-hides-and-replaces' = {
        $editor = [TextEditorController]::new('one two three')
        $layer = [TextPresentationLayer]::new($editor.Document)
        $box = [ElementHandle]::new()
        $window = Show { [TextEditor]@{ Controller = $editor; Handle = $box; Layers = [TextPresentationLayer[]] $layer; Width = 300; Height = 100; FontFamily = 'Test'; FontSize = 20 } }
        $end = { Frames $window 2; $box.GetTextCaretRect(13).X }
        $plain = & $end
        $layer.SetHiddenRange('hide', [TextRange]::new(3, 4))
        (& $end) -lt $plain
        $null = $layer.Remove('hide')
        $layer.SetReplacement('replace', [TextRange]::new(0, 3), 'a much longer text')
        (& $end) -gt $plain
        $layer.Clear()
        ((& $end) -eq $plain), $editor.Document.GetText()
    }
    'editor-shows-elements' = {
        $editor = [TextEditorController]::new("one two`nthree")
        $layer = [TextPresentationLayer]::new($editor.Document)
        $inline, $block = Handles 2
        $layer.SetInlineSlot('inline', [TextRange]::new(3, 1), [Container]@{ Handle = $inline; Width = 40; Height = 10 })
        $layer.SetBlockSlot('block', [TextRange]::new(8, 5), [Container]@{ Handle = $block; Height = 50 })
        (Show { [TextEditor]@{ Controller = $editor; Layers = [TextPresentationLayer[]] $layer; Width = 300; Height = 200; FontFamily = 'Test'; FontSize = 20 } }).RenderFrame()
        N $inline.BorderBox.Width $inline.BorderBox.Height $block.BorderBox.Height
        $block.BorderBox.Y -gt $inline.BorderBox.Y
    }
    'editor-password-purpose' = { Error { Show { [TextEditor]@{ Controller = [TextEditorController]::new(); InputOptions = [TextInputOptions]::new('Password') } } } }
    'field-text-input-client' = { Error { Show { [TextEntry]@{ Ime = [TextIme]::new({ }) } } } }
    'document-edits' = {
        $document = [TextDocument]::new("one`ntwo")
        $s = @{ Changes = 0 }
        $document.add_Changed({ $s.Changes++ })
        $null = $document.Apply([TextChange]::new([TextRange]::new(3, 1), ' '))
        $null = $document.ApplyTransaction([TextChange[]]([TextChange]::new([TextRange]::new(0, 3), '1'), [TextChange]::new([TextRange]::new(4, 3), '2')))
        $document.GetText(), '|'
        $null = $document.Undo()
        $document.GetText(), $document.CanUndo, $document.CanRedo, $s.Changes, $document.Length, (Error { $document.Apply([TextChange]::new([TextRange]::new(50, 1), '')) })
    }
    'document-lines' = {
        $document = [TextDocument]::new("one`r`ntwo`n`nfour")
        $document.LineCount, $document.GetLineText(1), $document.GetLineRange(1).Start, $document.GetLineIndex(6), $document.GetLineText(2).Length, $document.GetText([TextRange]::new(0, 3))
    }
    'document-snapshot' = {
        $document = [TextDocument]::new('abc')
        $old = $document.Snapshot()
        $null = $document.Apply([TextChange]::new([TextRange]::new(0, 1), 'x'))
        $old.GetText(), $document.Snapshot().GetText(), ($old.Version -lt $document.Version), $old.LineCount, $old.Length
    }
    'document-undo-group' = {
        $document = [TextDocument]::new()
        $group = $document.UndoGroup()
        foreach ($i in 0..2) { $null = $document.Apply([TextChange]::new([TextRange]::new($i, 0), $i)) }
        $group.Dispose()
        $document.BreakUndoGroup()
        $null = $document.Apply([TextChange]::new([TextRange]::new(3, 0), 'z'))
        $null = $document.Undo()
        $document.GetText(), '|'
        $null = $document.Undo()
        $document.GetText(), $document.Redo(), $document.GetText()
    }
    'rich-text-copy' = {
        $fragment = [RichTextFragment]::new('one two', [TextStyleRange[]] [TextStyleRange]::new(4, 3, [Style]@{ FontWeight = 700 }, 'bold'))
        $data = [RichTextCodec]::Write($fragment)
        $read = $data.Representations | ForEach-Object { [RichTextCodec]::TryRead($_.ContentType, $_.Bytes) } | Where-Object { $_.Styles.Count } | Select-Object -First 1
        $bold = ($read.Styles | Where-Object { $_.Style.FontWeight -eq 700 }).Range
        $read.Text, $bold.Start, $bold.Length, ([RichTextCodec]::TryRead('text/html', [byte[]] 255)?.Styles?.Count ?? -1), [RichTextFragment]::Empty.Text.Length
    }
    'rich-text-paste' = {
        $editor = [TextEditorController]::new('one ')
        $layer = [TextPresentationLayer]::new($editor.Document)
        $null = Show { [TextEditor]@{ Controller = $editor; RichTextLayer = $layer; Layers = [TextPresentationLayer[]] $layer; Width = 200; Height = 100 } }
        $editor.Selection = [TextSelection]::new(4, 4)
        $editor.ReplaceSelection($layer, 'two', [TextStyleRange[]] [TextStyleRange]::new(0, 3, [Style]@{ FontWeight = 700 }))
        $editor.Document.GetText(), $layer.GetStyles()[0].Range.Start, $editor.Selection.Active.Offset
    }
}
