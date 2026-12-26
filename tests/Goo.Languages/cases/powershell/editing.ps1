using namespace System
using namespace System.Collections.Generic
using namespace System.Text
using namespace System.Threading
using namespace Goo
using namespace Goo.Embedding

# Text selection, composition, commands and drags in more depth.

function OpenEditor($openedText, $openedValues = @{}) {
    $openedEditor = [TextEditorController]::new($openedText)
    $openedWindow = Show { [TextEditor](@{ Controller = $openedEditor; AutoFocus = $true; Width = 300; Height = 200; FontFamily = 'Test'; FontSize = 20 } + $openedValues) }.GetNewClosure()
    $openedWindow.RenderFrame()
    $openedWindow, $openedEditor
}

function EditorState($askedEditor) { "$($askedEditor.Document.GetText().Replace("`n", '|'))[$($askedEditor.Selection.Anchor.Offset)-$($askedEditor.Selection.Active.Offset)]" }

function FieldState($askedWindow) {
    $asked = $askedWindow.Input.Editor
    $asked ? "$($asked.Text)[$($asked.SelectionStart)-$($asked.SelectionEnd)]" : 'none'
}

function Composed($askedWindow) {
    $asked = $askedWindow.Input.Editor
    $asked.CompositionStart -ge 0 ? $asked.Text.Substring($asked.CompositionStart, $asked.CompositionEnd - $asked.CompositionStart) : 'none'
}

# The text that a mouse selects between two places. The second script block sees $window.
function Copied($copiedContent, $selecting) {
    $window = Show { Nest ([Container]@{ AlignItems = 'Start' }) (& $copiedContent) }
    $window.RenderFrame()
    & $selecting
    $selected = $window.Window.Input.SelectedText
    $selected ? $selected.Replace("`n", '|') : 'nothing'
}

function Words($wordsText = 'one two three') { [Text]@{ Content = $wordsText; Selectable = $true; FontFamily = 'Test'; FontSize = 20 } }

# A drag from one box to another, and what happens before the button goes up. The script block sees $window.
function DragAcross($finish) {
    $log = [List[string]]::new()
    $source = [DragSource]::new({ [DragData]::new('item', 'Copy') }, { param($e) $log.Add("end:$($e.Kind):$($e.Effect)") })
    $target = [DropTarget]::new({ 'Copy' }, { param($e) if ($e.Kind -ne 'Move') { $log.Add($e.Kind) } })
    $window = Show { , [Row]::new([Container]@{ Width = 100; Height = 100; DragSource = $source }, [Container]@{ Width = 100; Height = 100; DropTarget = $target }) }
    Down $window 50 50
    MoveTo $window 80 50
    MoveTo $window 150 50
    $null = & $finish
    Up $window 150 50
    $log
}

[ordered]@{
    'composition-in-an-editor' = {
        $window, $editor = OpenEditor 'abcdef'
        $editor.Selection = [TextSelection]::new(1, 3)
        $null = $window.Input.SetComposition('xyz', 1, 1)
        $window.RenderFrame()
        (EditorState $editor), $editor.Composition.Text, (Composed $window)
        $null = $window.Input.SetComposition('w', 1, 0)
        $null = $window.Input.FinishComposition()
        $window.RenderFrame()
        (EditorState $editor), ($null -eq $editor.Composition)
        Press $window Z ([KeyModifiers]::Primary)
        EditorState $editor
    }
    'composition-is-canceled' = {
        $window, $editor = OpenEditor 'abc'
        $null = $window.Input.SetComposition('x', 1, 0)
        $window.Input.CancelComposition()
        $window.RenderFrame()
        (EditorState $editor), $window.Input.CancelComposition(), $window.Input.FinishComposition(), $editor.Document.CanUndo
    }
    'composition-of-existing-text' = {
        $window, $editor = OpenEditor 'hello world'
        $window.Input.SetCompositionRange(6, 11), $editor.Composition.Text
        $null = $window.Input.SetComposition('there', 5, 0)
        $null = $window.Input.CommitText('there!')
        $window.RenderFrame()
        (EditorState $editor), $window.Input.SetCompositionRange(5, 99), $window.Input.SetCompositionRange(3, 1)
    }
    'composition-and-nearby-text' = {
        $window, $editor = OpenEditor 'abcdef'
        $editor.Selection = [TextSelection]::new(3, 3)
        $null = $window.Input.SetComposition('xy', 2, 0)
        $window.Input.DeleteSurroundingText(1, 2)
        $window.RenderFrame()
        (EditorState $editor), $editor.Composition.Text
        $null = $window.Input.CommitText('z')
        $window.RenderFrame()
        EditorState $editor
    }
    'composition-in-a-field' = {
        $s = @{ Log = '' }
        $window = Show { [TextEntry]@{ AutoFocus = $true; DefaultValue = 'abcdef'; OnChange = { param($value) $s.Log += "$value," } } }
        $window.RenderFrame()
        $window.Input.SetCompositionRange(1, 3), (Composed $window)
        $null = $window.Input.SetComposition('X', 1, 0)
        $null = $window.Input.DeleteSurroundingText(1, 1)
        $null = $window.Input.FinishComposition()
        $window.RenderFrame()
        FieldState $window
        $null = $window.Input.SetComposition('q', 1, 0)
        $null = $window.Input.CancelComposition()
        $window.RenderFrame()
        (FieldState $window), $s.Log
    }
    'composition-in-a-field-with-a-fixed-value' = {
        $window = Show { [TextEntry]@{ Value = 'abc'; OnChange = { }; AutoFocus = $true } }
        $window.RenderFrame()
        $null = $window.Input.SetComposition('x', 1, 0)
        $window.RenderFrame()
        FieldState $window
        $null = $window.Input.CommitText('x')
        Frames $window 2
        FieldState $window
    }
    'composition-in-read-only-text' = {
        $window, $editor = OpenEditor 'abc' @{ ReadOnly = $true }
        $null = $window.Input.CommitText('y')
        $window.Input.SetComposition('x', 1, 0), $window.Input.DeleteSurroundingText(1, 1), (EditorState $editor)
    }
    'keys-while-composing' = {
        $s = @{ Log = '' }
        $window = Show { Nest ([Container]@{ OnKeyDown = { param($e) $s.Log += "$($e.IsComposing):$($e.Is('F5')) "; $false } }) ([TextEntry]@{ AutoFocus = $true }) }
        $window.RenderFrame()
        Press $window F5
        $null = $window.Input.SetComposition('x', 1, 0)
        $window.RenderFrame()
        Press $window F5
        $s.Log
    }
    'focus-lost-while-composing' = {
        $other = [ElementHandle]::new()
        $s = @{ Text = '' }
        $window = Show { , [Column]::new([TextEntry]@{ AutoFocus = $true; OnChange = { param($value) $s.Text = $value } }, [Button]@{ Handle = $other }) }
        $window.RenderFrame()
        $null = $window.Input.SetComposition('ab', 2, 0)
        $window.RenderFrame()
        $null = $other.Focus()
        Frames $window 2
        "[$($s.Text)]", ($null -eq $window.Input.Editor), $other.IsFocused
    }
    'password-with-emoji' = {
        $field = { param($value) Show { [TextEntry]@{ AutoFocus = $focused; Password = $true; DefaultValue = $value; Width = 300; FontFamily = 'Test' } } }
        $focused = $false
        $emoji, $three, $four = 'a👍🏽b', 'abc', 'abcd' | ForEach-Object { , (& $field $_).Capture().Pixels }
        (SamePixels $emoji $three), (SamePixels $four $three)
        $focused = $true
        $ends = foreach ($value in 'a👍🏽b', 'abc') {
            $window = & $field $value
            Press $window End
            $window.Input.Editor.CaretArea.X
        }
        $ends[0] -eq $ends[1]
    }
    'select-with-the-mouse' = { Copied { Words } { Down $window 1 10; MoveTo $window 200 10; Up $window 200 10 } }
    'select-a-word-and-a-line' = {
        $words = { Words "one twotwo three`nnext" }
        $press = { Down $window 50 10; Up $window 50 10 }
        Copied $words { & $press; & $press }
        Copied $words { & $press; & $press; & $press }
        Copied $words { & $press; Down $window 50 10; MoveTo $window 100 10; Up $window 100 10 }
    }
    'select-with-keys' = {
        Copied { Words } {
            Down $window 1 10
            MoveTo $window 20 10
            Up $window 20 10
            Press $window Right ([KeyModifiers]::Shift)
            Press $window End ([KeyModifiers]::Shift)
        }
    }
    'select-with-shift-and-a-click' = {
        Copied { Words } {
            Down $window 1 10
            Up $window 1 10
            $window.Input.PointerPress(1, 'Mouse', 100, 10, 'Primary', [KeyModifiers]::Shift, 1)
            $window.Input.PointerRelease(1, 'Mouse', 100, 10, 'Primary', [KeyModifiers]::Shift, 0)
            $window.RenderFrame()
        }
    }
    'select-over-several-texts' = { Copied { , [Column]::new((Words 'first'), [Container]::new((Words 'second')), (Words 'third')) } { Down $window 15 5; MoveTo $window 25 60; Up $window 25 60 } }
    'select-and-scroll' = {
        $area = [ElementHandle]::new()
        $window = Show {
            $lines = 0..39 | ForEach-Object { Words "line $_" }
            Nest ([Container]@{ Handle = $area; Height = 100; Overflow = 'Scroll' }) @lines
        }
        Down $window 5 10
        MoveTo $window 30 140
        Frames $window 60
        Up $window 30 140
        ($area.ScrollOffset.Y -gt 50), $window.Window.Input.SelectedText.Contains('line 5')
    }
    'select-in-a-turned-text' = {
        $selected = Copied { Nest ([Container]@{ Margin = 100; Transform = [Transform]::Rotation(90) }) (Words) } {
            Down $window 160 60
            for ($y = 80; $y -lt 260; $y += 20) { MoveTo $window 160 $y }
            Up $window 160 240
        }
        $selected -eq 'nothing' ? 'nothing' : 'some text'
    }
    'words-in-an-editor-by-mouse' = {
        $window, $editor = OpenEditor "one twotwo three`nnext line"
        Down $window 60 10
        Up $window 60 10
        Down $window 60 10
        EditorState $editor
        MoveTo $window 130 10
        Up $window 130 10
        EditorState $editor
        foreach ($i in 1..3) {
            Down $window 20 40
            Up $window 20 40
        }
        EditorState $editor
    }
    'position-in-a-field-and-an-editor' = {
        $field, $editor = Handles 2
        $window = Show {
            , [Column]::new(
                [TextEntry]@{ Handle = $field; DefaultValue = 'one two'; Width = 200; FontFamily = 'Test'; FontSize = 20 },
                [TextEditor]@{ Controller = [TextEditorController]::new("one`ntwo"); Handle = $editor; Width = 200; Height = 100; FontFamily = 'Test'; FontSize = 20 })
        }
        $window.RenderFrame()
        $rects = { param($box, $length) $box.GetTextRangeRects([TextRange]::new(0, $length)).Count }
        $caret = $editor.GetTextCaretRect(5)
        $field.GetTextPositionAt([Point]::new(2, 10), 'Element').Offset, $field.GetTextPositionAt([Point]::new(190, 10), 'Element').Offset, (& $rects $field 3)
        $editor.GetTextPositionAt([Point]::new($caret.X, $caret.Y + 2)).Offset, (& $rects $editor 6), (& $rects $editor 0), ($null -eq $editor.GetTextCaretRect(99)), (& $rects $field 99)
    }
    'text-of-both-directions' = {
        $box = [ElementHandle]::new()
        $window = Show { [TextEntry]@{ Handle = $box; AutoFocus = $true; DefaultValue = 'ab אבג cd'; Width = 300; FontSize = 20 } }
        Press $window Home
        $visited = [SortedSet[int]]::new()
        foreach ($i in 1..15) {
            Press $window Right
            $null = $visited.Add($window.Input.Editor.SelectionStart)
        }
        ($visited -join ','), $window.Input.Editor.SelectionStart, $box.GetTextRangeRects([TextRange]::new(1, 4)).Count
    }
    'lines-that-break-at-numbers' = {
        $least = {
            param($text)
            $box = [ElementHandle]::new()
            $null = Show { Nest ([Container]@{ AlignItems = 'Start' }) ([Text]@{ Content = $text; Handle = $box; Width = [Length]::MinContent; FontFamily = 'Test'; FontSize = 20 }) }
            $box.BorderBox.Width
        }
        # The longest part that stays on one line.
        $parts = [ordered]@{
            'a 12.5% b' = '12.5%'; '$1,000.50 x' = '$1,000.50'; 'i (MM) i' = '(MM)'; 'MM-ii c' = 'MM-'; 'i “MM” i' = '“MM”'; "i M`u{a0}M i" = "M`u{a0}M"; 'i 2024-12-26 i' = '2024-12-26'; '日本語' = '日'
        }
        foreach ($text in $parts.Keys) { [Math]::Abs((& $least $text) - (& $least $parts[$text])) -le 1 }
    }
    'rich-text-that-is-cut' = {
        foreach ($cut in ('some', 'LeftToRight'), ('אבג', 'RightToLeft')) {
            $box = [ElementHandle]::new()
            $null = Show {
                $text = [Text]::new([TextSpan]::new($cut[0]), [TextSpan]::new(' more words here'))
                $text.Handle, $text.Width, $text.Direction, $text.TextWrap, $text.TextTrimming, $text.FontSize = $box, 80, $cut[1], 'NoWrap', 'Ellipsis', 20
                $text
            }
            N $box.BorderBox.Width
        }
    }
    'text-that-fades-out' = {
        foreach ($trimming in 'Fade', 'None') {
            $text = [Text]@{ Content = 'M' * 16; Width = 100; TextWrap = 'NoWrap'; TextTrimming = $trimming; FontFamily = 'Test'; FontSize = 40; FontWeight = 900; Color = [Color]::Black }
            $picture = (Show { Nest ([Container]@{ BackgroundColor = [Color]::White; AlignItems = 'Start' }) $text } 200 60).Capture()
            $dark = {
                param($from, $to)
                $count = 0
                for ($x = $from; $x -lt $to; $x++) {
                    for ($y = 0; $y -lt 60; $y++) { if ([string]::CompareOrdinal((Pixel $picture $x $y), '303030') -lt 0) { $count++ } }
                }
                $count
            }
            ((& $dark 0 60) -gt 100), ((& $dark 92 100) -gt 10), (& $dark 101 200)
        }
    }
    'placeholder-that-changes' = {
        $words = [State[string]]::new('first')
        $window = Show { , [Column]::new([TextEntry]@{ Placeholder = $words.Value }, [TextEditor]@{ Controller = [TextEditorController]::new(); Placeholder = $words.Value; Height = 50 }) }
        $window.RenderFrame()
        $before = $window.Capture().Pixels
        $words.Value = 'second'
        Frames $window 2
        -not (SamePixels $before $window.Capture().Pixels)
    }
    'editor-up-and-down' = {
        $window, $editor = OpenEditor "a long first line`nab`n`nanother long line"
        $editor.Selection = [TextSelection]::new(9, 9)
        $offsets = foreach ($key in 'Down', 'Down', 'Down', 'Down', 'Up', 'Up', 'Up', 'Up') {
            Press $window $key
            "$($editor.Selection.Active.Offset) "
        }
        $offsets -join ''
    }
    'editor-over-replaced-text' = {
        $editor = [TextEditorController]::new('one two three')
        $layer = [TextPresentationLayer]::new($editor.Document)
        $window = Show { [TextEditor]@{ Controller = $editor; Layers = [TextPresentationLayer[]] $layer; AutoFocus = $true; Width = 300; Height = 100; FontFamily = 'Test'; FontSize = 20 } }
        $layer.SetReplacement('r', [TextRange]::new(4, 3), '2')
        Frames $window 2
        Press $window Home ([KeyModifiers]::Primary)
        $offsets = foreach ($i in 1..7) {
            Press $window Right
            "$($editor.Selection.Active.Offset) "
        }
        Press $window Left
        Press $window Left
        Press $window Left ([KeyModifiers]::Shift)
        ($offsets -join ''), (EditorState $editor)
    }
    'layers-follow-the-edits' = {
        $document = [TextDocument]::new('one two three four')
        $layer = [TextPresentationLayer]::new($document)
        $layer.SetStyle('one', [TextRange]::new(0, 3), [Style]@{ FontWeight = 700 })
        $layer.SetStyle('three', [TextRange]::new(8, 5), [Style]@{ FontWeight = 700 })
        $layer.SetStyle('four', [TextRange]::new(14, 4), [Style]@{ FontWeight = 700 })
        $layer.SetHiddenRange('hidden', [TextRange]::new(4, 3))
        $styles = { ($layer.GetStyles() | ForEach-Object { "$($_.Key):$($_.Range.Start)+$($_.Range.Length)" }) -join ',' }
        $null = $document.Apply([TextChange]::new([TextRange]::new(10, 1), 'XY'))
        & $styles
        $null = $document.Apply([TextChange]::new([TextRange]::new(0, 8), ''))
        & $styles
        $layer.RemoveProjection('hidden')
        $null = $document.Undo()
        $layer.GetStyles()[0].Range.Length, $layer.GetStyles()[2].Range.Start, $document.GetText()
    }
    'undo-gives-a-style-its-range-back' = {
        $document = [TextDocument]::new('one two three four')
        $layer = [TextPresentationLayer]::new($document)
        $layer.SetStyle('three', [TextRange]::new(8, 5), [Style]@{ FontWeight = 700 })
        $null = $document.Apply([TextChange]::new([TextRange]::new(10, 6), 'XY'))
        $null = $document.Undo()
        $range = $layer.GetStyles()[0].Range
        $document.GetText(), $range.Start, $range.Length
    }
    'layers-that-overlap' = {
        $editor = [TextEditorController]::new('one two three')
        $a, $b = [TextPresentationLayer]::new($editor.Document), [TextPresentationLayer]::new($editor.Document)
        $a.SetReplacement('a', [TextRange]::new(0, 5), 'x')
        $b.SetHiddenRange('b', [TextRange]::new(4, 3))
        Error { $a.SetHiddenRange('c', [TextRange]::new(3, 4)) }
        Error { Show { [TextEditor]@{ Controller = $editor; Layers = [TextPresentationLayer[]]($a, $b) } } }
        Error { $a.SetStyle('s', [TextRange]::new(10, 9), [Style]::new()) }
        Error { [TextEditor]@{ Controller = $editor; Layers = [TextPresentationLayer[]] [TextPresentationLayer]::new([TextDocument]::new()) } }
    }
    'editor-in-rich-text' = {
        $editor = [TextEditorController]::new('plain')
        $layer = [TextPresentationLayer]::new($editor.Document)
        $window = OpenPlatform { [TextEditor]@{ Controller = $editor; RichTextLayer = $layer; Layers = [TextPresentationLayer[]] $layer; AutoFocus = $true; Width = 300; Height = 100 } }
        $window.Clip = [RichTextCodec]::Write([RichTextFragment]::new('bold', [TextStyleRange[]] [TextStyleRange]::new('k', [TextRange]::new(1, 2), [Style]@{ FontWeight = 700 })))
        $editor.Selection = [TextSelection]::new(5, 5)
        $null = $window.Window.Input.Execute([TextCommand]::PasteFromClipboard())
        $null = [SpinWait]::SpinUntil({ $window.Pump(); $editor.Document.Length -gt 5 }, 3000)
        $style = $layer.GetStyles() | Where-Object { $_.Style.FontWeight -eq 700 }
        $style.Range.Start, $style.Range.Length
        $editor.Selection = [TextSelection]::new(4, 8)
        $null = $editor.Execute([TextCommand]::new('Copy'))
        $null = [SpinWait]::SpinUntil({ $window.Pump(); @($window.Clip.Representations | Where-Object { [Encoding]::UTF8.GetString($_.Bytes.ToArray()).Contains('nbol') }).Count -gt 0 }, 1000)
        $copied = $window.Clip.Representations | ForEach-Object { [RichTextCodec]::TryRead($_.ContentType, $_.Bytes) } | Where-Object { $_.Styles.Count -gt 0 } | Select-Object -First 1
        $null = $editor.Execute([TextCommand]::new('Cut'))
        $null = [SpinWait]::SpinUntil({ $window.Pump(); $editor.Document.Length -lt 9 }, 3000)
        $copied.Text, $copied.Styles.Count, (EditorState $editor)
    }
    'drag-goes-on-after-escape' = { DragAcross { Press $window Escape } }
    'drag-is-canceled-by-code' = { DragAcross { $window.Input.CancelDrag(); $window.RenderFrame() } }
    'drag-over-nothing' = { DragAcross { MoveTo $window 350 250; Up $window 350 250 } }
    'drag-with-keys-held' = {
        $log = [List[string]]::new()
        $source = [DragSource]::new({ [DragData]::new('item', [DragEffect]'Copy, Move') }, { param($e) $log.Add("end:$($e.Effect)") })
        $target = [DropTarget]::new({ param($e) $e.Modifiers.HasFlag([KeyModifiers]::Shift) ? 'Move' : 'Copy' })
        $window = Show { , [Row]::new([Container]@{ Width = 100; Height = 100; DragSource = $source }, [Container]@{ Width = 100; Height = 100; DropTarget = $target }) }
        Down $window 50 50
        MoveTo $window 80 50
        MoveTo $window 150 50
        $window.Input.KeyPress('ShiftLeft', [KeyModifiers]::Shift)
        $window.RenderFrame()
        $window.Input.PointerRelease(1, 'Mouse', 150, 50, 'Primary', [KeyModifiers]::Shift, 0)
        $window.RenderFrame()
        $log
    }
    'drag-target-that-goes-away' = {
        $there = [State[bool]]::new($true)
        $log = [List[string]]::new()
        $source = [DragSource]::new({ [DragData]::new('item', 'Copy') }, { param($e) $log.Add("end:$($e.Kind)") })
        $target = [DropTarget]::new({ 'Copy' }, { param($e) if ($e.Kind -ne 'Move') { $log.Add($e.Kind) } })
        $window = Show { , [Row]::new([Container]@{ Width = 100; Height = 100; DragSource = $source }, ($there.Value ? [Container]@{ Width = 100; Height = 100; DropTarget = $target } : [Container]::new())) }
        Down $window 50 50
        MoveTo $window 80 50
        MoveTo $window 150 50
        $there.Value = $false
        Frames $window 2
        Up $window 150 50
        $log
    }
    'fast-touch-keeps-scrolling' = {
        $area = [ElementHandle]::new()
        $window = Show { Nest ([Container]@{ Handle = $area; Height = 200; Overflow = 'Scroll' }) ([Container]@{ Height = 5000; FlexShrink = 0 }) }
        Down $window 50 180 Touch
        for ($y = 160; $y -ge 40; $y -= 20) { MoveTo $window 50 $y Touch }
        $held = $area.ScrollOffset.Y
        Up $window 50 40 Touch
        Frames $window 10
        $moving = $area.ScrollOffset.Y
        Down $window 50 100 Touch
        $stopped = $area.ScrollOffset.Y
        Frames $window 10
        ($held -gt 50), ($moving -ge $held), ($area.ScrollOffset.Y -eq $stopped)
    }
    'touch-past-the-start' = {
        $area = [ElementHandle]::new()
        $window = Show { Nest ([Container]@{ Handle = $area; Height = 200; Overflow = 'Scroll' }) ([Container]@{ Height = 500; FlexShrink = 0 }) }
        Down $window 50 20 Touch
        for ($y = 40; $y -le 180; $y += 20) { MoveTo $window 50 $y Touch }
        N $area.ScrollOffset.Y
        $null = $window.Capture()
        Up $window 50 180 Touch
        Frames $window 120
        (N $area.ScrollOffset.Y), ($null -eq $window.NextFrameDelay)
    }
    'scrollbar-that-hides' = {
        $bar = [Scrollbar]@{ ThumbColor = $red; Thickness = 20; HideDelay = [TimeSpan]::FromMilliseconds(100); FadeDuration = [TimeSpan]::FromMilliseconds(100) }
        $window = Show { Nest ([Container]@{ Width = 100; Height = 100; Overflow = 'Scroll'; Scrollbar = $bar }) ([Container]@{ Height = 500; FlexShrink = 0; BackgroundColor = [Color]::White }) } 100 100
        $look = {
            $picture = $window.Capture()
            $colors = foreach ($y in 0..99) { Pixel $picture 92 $y }
            @($colors -ne 'ffffff').Count -gt 0 ? 'shown' : 'hidden'
        }
        $window.Input.PointerWheel(50, 50, 0, -1, [KeyModifiers]::None)
        $window.RenderFrame()
        & $look
        $null = Wait $window { $null -eq $window.NextFrameDelay }
        & $look
    }
}
