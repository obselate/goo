package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import Xunit

public class TextInputPrimitivesFixtures {
    @Fact
    public func SelectionMutationPreservesBothEndpointAffinities() -> UiTestThread.Check(
        check_SelectionMutationPreservesBothEndpointAffinities
    )

    private func check_SelectionMutationPreservesBothEndpointAffinities() bool {
        let resolver = Resolver{}
        let input = InputCoordinator()
        let root = Reconciler{Res: resolver}.Mount(TextEntry{Width: 200, Height: 40, Value: "hello"})
        Layout().Calculate(root, 200.0F, 40.0F)
        if !input.FocusElement(resolver, root) {
            return false
        }
        let selection = TextSelection{
            Anchor: TextPosition{Offset: 4, Affinity: TextAffinity.Downstream},
            Active: TextPosition{Offset: 1, Affinity: TextAffinity.Upstream},
        }
        if !input.SetEditorSelection(root, selection) {
            return false
        }
        guard let actual = input.EditorSelection() else {
            return false
        }
        return actual.Anchor.Offset == 4 && actual.Active.Offset == 1
        && actual.Anchor.Affinity == TextAffinity.Downstream && actual.Active.Affinity == TextAffinity.Upstream
    }

    @Fact
    public func SelectableTextUsesSelectionWithoutEditingOrIme() -> UiTestThread.Check(
        check_SelectableTextUsesSelectionWithoutEditingOrIme
    )

    private func check_SelectableTextUsesSelectionWithoutEditingOrIme() bool {
        let resolver = Resolver{}
        let reconciler = Reconciler{Res: resolver}
        let root = reconciler.Mount(Text{Content: "a😀 word\nlast", Selectable: true, Width: 200, FontSize: 16})
        Layout().Calculate(root, 200.0F, 100.0F)
        let input = InputCoordinator()
        if !input.FocusElement(resolver, root) || input.EditorSnapshot() != nil {
            return false
        }
        if !input.SetEditorSelection(root, 1, 3) || input.EditorSelection()?.Active.Offset != 3 {
            return false
        }
        if !input.AccessibilitySetSelection(resolver, root, 2, 1, 3)
        || root.Anchor != 1 || root.Caret != 3 {
            return false
        }
        if input.CommitEditorText(root, "changed") || root.Content != "a😀 word\nlast" {
            return false
        }
        if !input.ExecuteEditorCommand(
            root,
            resolver,
            TextCommand{Kind: TextCommandKind.MoveRight, ExtendSelection: true}
        )
        || root.Anchor != 1 || root.Caret != 4 {
            return false
        }
        if !input.ExecuteEditorCommand(root, resolver, TextCommand{Kind: TextCommandKind.SelectAll})
        || root.Anchor != 0 || root.Caret != root.Content.Length {
            return false
        }
        if !SelectableText.Pointer(root, 10.0F, 5.0F, false, 3, nil)
        || root.Anchor != 0 || root.Caret != 8 {
            return false
        }
        reconciler.Diff(root, Text{Content: "a", Selectable: true})
        if root.Anchor > 1 || root.Caret > 1 {
            return false
        }
        reconciler.Diff(root, Text{Content: "a"})
        return !root.Selectable && !root.Focusable && root.Anchor == 0 && root.Caret == 0
    }

    @Fact
    public func EditorAndVirtualRequireDeclarationMembersAtMount() -> UiTestThread.Check(
        check_EditorAndVirtualRequireDeclarationMembersAtMount
    )

    private func check_EditorAndVirtualRequireDeclarationMembersAtMount() bool {
        let reconciler = Reconciler{Res: Resolver{}}
        var rejected = 0
        try {
            reconciler.Mount(TextEditor{})
        } catch (_ InvalidOperationException) {
            rejected++
        }
        try {
            reconciler.Mount(Virtual{})
        } catch (_ InvalidOperationException) {
            rejected++
        }
        using let controller = TextEditorController(TextDocument("text"))
        using let layer = TextPresentationLayer(controller.Document)
        let editor = TextEditor{Layers: []TextPresentationLayer{layer}, Controller: controller}
        let root = reconciler.Mount(editor)
        return rejected == 2 && root.EditorController == controller
    }

    @Fact
    public func EntryUndoDropsOldestGroupsAtCountAndByteLimits() -> UiTestThread.Check(
        check_EntryUndoDropsOldestGroupsAtCountAndByteLimits
    )

    private func check_EntryUndoDropsOldestGroupsAtCountAndByteLimits() bool {
        for length in[]int32{4, 32768} {
            let limit = length == 4 ? 1000 : 512
            let resolver = Resolver{}
            let focus = FocusManager()
            let text = TextInput(focus)
            let root = Reconciler{Res: resolver}.Mount(TextEntry{Value: String('x', length)})
            focus.SetFocus(resolver, root)
            for i in 0 ... (limit + 1) {
                text.ExecuteEditorCommand(root, resolver, TextCommand{Kind: TextCommandKind.SelectAll})
                text.ExecuteEditorCommand(
                    root,
                    resolver,
                    TextCommand{Kind: TextCommandKind.Paste, Text: String('x', length - 4) + i.ToString("D4")}
                )
            }
            for i in 0 ... limit {
                if !text.ExecuteEditorCommand(root, resolver, TextCommand{Kind: TextCommandKind.Undo}) {
                    return false
                }
            }
            if root.Buffer != String('x', length - 4) + "0000" || root.Anchor != 0 || root.Caret != length
            || text.ExecuteEditorCommand(root, resolver, TextCommand{Kind: TextCommandKind.Undo}) {
                return false
            }
            for i in 0 ... limit {
                if !text.ExecuteEditorCommand(root, resolver, TextCommand{Kind: TextCommandKind.Redo}) {
                    return false
                }
            }
            if root.Buffer != String('x', length - 4) + limit.ToString("D4")
            || root.Anchor != length || root.Caret != length
            || text.ExecuteEditorCommand(root, resolver, TextCommand{Kind: TextCommandKind.Redo}) {
                return false
            }
            text.ExecuteEditorCommand(root, resolver, TextCommand{Kind: TextCommandKind.Undo})
            text.HandleChar(root, "a")
            text.HandleChar(root, "b")
            if text.ExecuteEditorCommand(root, resolver, TextCommand{Kind: TextCommandKind.Redo})
            || !text.ExecuteEditorCommand(root, resolver, TextCommand{Kind: TextCommandKind.Undo})
            || root.Buffer != String('x', length - 4) + (limit - 1).ToString("D4")
            || root.Anchor != 0 || root.Caret != length {
                return false
            }
        }
        return true
    }

    @Fact
    public func EntryInputOptionsReachPlatformAndProtectPasswords() -> UiTestThread.Check(
        check_EntryInputOptionsReachPlatformAndProtectPasswords
    )

    private func check_EntryInputOptionsReachPlatformAndProtectPasswords() bool {
        let resolver = Resolver{}
        let reconciler = Reconciler{Res: resolver}
        let options = TextInputOptions{
            Purpose: InputPurpose.Password,
            EnterAction: EnterAction.Next,
            AutofillHints: []string{"password"},
        }
        let root = reconciler.Mount(TextEntry{Value: "secret", InputOptions: options})
        let input = InputCoordinator()
        if !input.FocusElement(resolver, root) {
            return false
        }
        let first = input.EditorSnapshot()!!
        if first.InputOptions != options || !first.IsPassword || !root.Password {
            return false
        }
        reconciler.Diff(root, TextEntry{Value: "secret"})
        let next = input.EditorSnapshot()!!
        return next.InputOptions == nil && !next.IsPassword && !root.Password && next.Text == "secret"
    }

    @Fact
    public func UndoHistoryDropsOldestGroupsAndPreservesTypingAndRedo() -> UiTestThread.Check(
        check_UndoHistoryDropsOldestGroupsAndPreservesTypingAndRedo
    )

    private func check_UndoHistoryDropsOldestGroupsAndPreservesTypingAndRedo() bool {
        for grouped in[]bool{false, true} {
            let document = TextDocument("seed")
            using let controller = TextEditorController(document)
            for i in 0 ... 1005 {
                if grouped {
                    using let outer = document.UndoGroup()
                    {
                        using let inner = document.UndoGroup()
                        document.Apply(TextChange(TextRange(0, document.Length), "pending"))
                    }
                    document.Apply(TextChange(TextRange(0, document.Length), i.ToString()))
                } else {
                    document.Apply(TextChange(TextRange(0, document.Length), i.ToString()))
                }
            }
            controller.Execute(TextCommand{Kind: TextCommandKind.MoveDocumentEnd})
            controller.Execute(TextCommand{Kind: TextCommandKind.Insert, Text: "a"})
            controller.Execute(TextCommand{Kind: TextCommandKind.Insert, Text: "b"})
            if document.GetText() != "1004ab" || !document.Undo()
            || document.GetText() != "1004" {
                return false
            }
            for i in 0 ... 999 {
                if !document.Undo() {
                    return false
                }
            }
            if document.CanUndo || document.Undo() || document.GetText() != "5" {
                return false
            }
            for i in 0 ... 1000 {
                if !document.Redo() {
                    return false
                }
            }
            if document.CanRedo || document.Redo() || document.GetText() != "1004ab" {
                return false
            }
            if !document.Undo() {
                return false
            }
            document.Apply(TextChange(TextRange(0, document.Length), "branch"))
            if document.CanRedo || !document.Undo() || document.GetText() != "1004"
            || !document.Redo() || document.GetText() != "branch" {
                return false
            }
        }
        return true
    }

    @Fact
    public func TextChangesSnapCaretToGraphemeBoundaries() -> UiTestThread.Check(
        check_TextChangesSnapCaretToGraphemeBoundaries
    )

    private func check_TextChangesSnapCaretToGraphemeBoundaries() bool {
        for kind in[]TextCommandKind{TextCommandKind.Insert, TextCommandKind.Paste, TextCommandKind.CommitComposition} {
            using let controller = TextEditorController(TextDocument("x"))
            controller.Execute(TextCommand{Kind: TextCommandKind.SelectAll})
            controller.Execute(TextCommand{Kind: TextCommandKind.Insert, Text: "\u0301"})
            controller.Execute(TextCommand{Kind: TextCommandKind.MoveDocumentStart})
            if kind == TextCommandKind.CommitComposition {
                controller.UpdateComposition("a", 1, 0)
                controller.CommitComposition()
            } else {
                controller.Execute(TextCommand{Kind: kind, Text: "a"})
            }
            if controller.Document.GetText() != "a\u0301" || controller.Selection.Anchor.Offset != 2
            || controller.Selection.Active.Offset != 2 {
                return false
            }
            controller.Execute(TextCommand{Kind: TextCommandKind.MoveLeft})
            if controller.Selection.Active.Offset != 0 {
                return false
            }
            controller.Execute(TextCommand{Kind: TextCommandKind.MoveRight})
            if controller.Selection.Active.Offset != 2 {
                return false
            }
        }
        return true
    }

    @Fact
    public func RichReplacementSnapsCaretToGraphemeBoundaries() -> UiTestThread.Check(
        check_RichReplacementSnapsCaretToGraphemeBoundaries
    )

    private func check_RichReplacementSnapsCaretToGraphemeBoundaries() bool {
        using let controller = TextEditorController(TextDocument("\u0301"))
        using let layer = TextPresentationLayer(controller.Document)
        controller.ReplaceSelection(layer, "a", Array.Empty[TextStyleRange]())
        if controller.Document.GetText() != "a\u0301" || controller.Selection.Anchor.Offset != 2
        || controller.Selection.Active.Offset != 2 {
            return false
        }
        controller.Execute(TextCommand{Kind: TextCommandKind.MoveLeft})
        if controller.Selection.Active.Offset != 0 {
            return false
        }
        controller.Execute(TextCommand{Kind: TextCommandKind.MoveRight})
        return controller.Selection.Active.Offset == 2
    }

    @Fact
    public func DeletionSnapsCaretAfterJoiningCrLf() -> UiTestThread.Check(check_DeletionSnapsCaretAfterJoiningCrLf)

    private func check_DeletionSnapsCaretAfterJoiningCrLf() bool {
        for kind in[]TextCommandKind{
            TextCommandKind.DeleteBackward,
            TextCommandKind.DeleteForward,
            TextCommandKind.DeleteWordBackward,
            TextCommandKind.DeleteWordForward,
            TextCommandKind.Cut
        } {
            using let controller = TextEditorController(TextDocument("a\rX\nb"))
            controller.Selection = TextSelection(
                TextPosition(2, TextAffinity.Upstream),
                TextPosition(3, TextAffinity.Downstream)
            )
            controller.Execute(TextCommand{Kind: kind})
            if controller.Document.GetText() != "a\r\nb" || controller.Selection.Anchor.Offset != 3
            || controller.Selection.Active.Offset != 3 {
                return false
            }
            controller.Execute(TextCommand{Kind: TextCommandKind.MoveLeft})
            if controller.Selection.Active.Offset != 1 {
                return false
            }
            controller.Execute(TextCommand{Kind: TextCommandKind.MoveRight})
            if controller.Selection.Active.Offset != 3 {
                return false
            }
        }
        return true
    }

    @Fact
    public func WordCommandsUseSelectionWordBoundaries() -> UiTestThread.Check(
        check_WordCommandsUseSelectionWordBoundaries
    )

    private func check_WordCommandsUseSelectionWordBoundaries() bool {
        for value in[]string{"foo_bar", "a\u0301_b", "\u0301_ab"} {
            let document = TextDocument(value + ", next")
            using let controller = TextEditorController(document)
            controller.Execute(TextCommand{Kind: TextCommandKind.SelectWord})
            if controller.Selection.Active.Offset != value.Length {
                return false
            }
            controller.Execute(TextCommand{Kind: TextCommandKind.MoveDocumentStart})
            controller.Execute(TextCommand{Kind: TextCommandKind.MoveWordRight})
            if controller.Selection.Active.Offset != value.Length {
                return false
            }
            controller.Execute(TextCommand{Kind: TextCommandKind.MoveWordRight})
            if controller.Selection.Active.Offset != document.Length {
                return false
            }
            controller.Execute(TextCommand{Kind: TextCommandKind.MoveWordLeft})
            if controller.Selection.Active.Offset != value.Length + 2 {
                return false
            }
            controller.Execute(TextCommand{Kind: TextCommandKind.MoveWordLeft})
            if controller.Selection.Active.Offset != 0 {
                return false
            }
            controller.Execute(TextCommand{Kind: TextCommandKind.DeleteWordForward})
            if document.GetText() != ", next" {
                return false
            }
            controller.Execute(TextCommand{Kind: TextCommandKind.Undo})
            controller.Execute(TextCommand{Kind: TextCommandKind.DeleteWordBackward})
            if document.GetText() != ", next" {
                return false
            }
        }
        return true
    }

    @Fact
    public func PlatformCommitsStopAfterFocusGenerationChanges() -> UiTestThread.Check(
        check_PlatformCommitsStopAfterFocusGenerationChanges
    )

    private func check_PlatformCommitsStopAfterFocusGenerationChanges() bool {
        for mode in 0 ... 3 {
            for bounce in[]bool{false, true} {
                let resolver = Resolver{}
                let focus = FocusManager()
                let text = TextInput(focus)
                var first Node?
                var second Node?
                var expectedCaret int32
                let root = Reconciler{Res: resolver}.Mount(
                    Container(){
                        TextEntry{
                            Value: "abcd",
                            OnChange: (value string) -> {
                                focus.SetFocus(resolver, second)
                                if bounce {
                                    focus.SetFocus(resolver, first)
                                }
                                expectedCaret = focus.FocusedNode()!!.Caret
                            }
                        },
                        TextEntry{Value: "123456789"},
                    }
                )
                first = root.Children[0]
                second = root.Children[1]
                focus.SetFocus(resolver, first)
                text.SetEditorSelection(root, 1, 1)
                if mode != 2 {
                    text.HandleComposition(root, "X", 1, 0)
                }
                if mode == 0 {
                    text.FinishComposition(root)
                } else if mode == 1 {
                    text.SetEditorCompositionRange(root, 0, 1)
                } else {
                    text.DeleteSurroundingText(root, 1, 0)
                }
                let target = bounce ? first : second
                if focus.FocusedNode() != target || target.Caret != expectedCaret
                || target.Anchor != expectedCaret {
                    return false
                }
                if text.EditorSnapshot()!!.CompositionStart != -1 {
                    return false
                }
                if second.Buffer != "123456789" {
                    return false
                }
            }
        }
        return true
    }

    @Fact
    public func GenericCallbacksReceiveNormalizedUtf16Payloads() -> UiTestThread.Check(
        check_GenericCallbacksReceiveNormalizedUtf16Payloads
    )

    private func check_GenericCallbacksReceiveNormalizedUtf16Payloads() bool {
        var committed = ""
        var compositionText = ""
        var selectionStart = -1
        var selectionLength = -1
        var candidate = ""
        var selectedCandidate = 0
        var horizontal = false
        var cancellations int32
        let root = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Width: 100,
                Height: 30,
                Focusable: true,
                Ime: TextIme{
                    OnInput: (value string) -> {
                        committed = value
                    },
                    OnComposition: (value TextCompositionEvent) -> {
                        compositionText = value.Text
                        selectionStart = value.SelectionStart
                        selectionLength = value.SelectionLength
                    },
                    OnCandidates: (value TextCandidateEvent) -> {
                        candidate = value.Candidates.Count == 0 ? "" : value.Candidates[0]
                        selectedCandidate = value.SelectedCandidate
                        horizontal = value.Horizontal
                    },
                    OnCompositionCancel: () -> {
                        cancellations++
                    },
                },
            }
        )
        let resolver = Resolver{}
        let keyboard = InputCoordinator()
        keyboard.FocusElement(resolver, root)
        keyboard.QueueText("😀")
        keyboard.QueueComposition("a😀b", 2, 0)
        keyboard.QueueCompositionCandidates([]string{"first", "second"}, 7, true)
        keyboard.QueueCompositionCancel()
        let changed = keyboard.Drain(root, resolver, 0.0, nil)
        return !changed && committed == "😀" && compositionText == "a😀b"
        && selectionStart == 0 && selectionLength == 0 && candidate == "first"
        && selectedCandidate == -1 && horizontal && cancellations == 1
    }

    @Fact
    public func GenericPlatformCommitReportsAcceptanceAfterFocusChange() -> UiTestThread.Check(
        check_GenericPlatformCommitReportsAcceptanceAfterFocusChange
    )

    private func check_GenericPlatformCommitReportsAcceptanceAfterFocusChange() bool {
        let resolver = Resolver{}
        let input = InputCoordinator()
        var other Node?
        var received = ""
        let root = Reconciler{Res: resolver}.Mount(
            Container(){
                Container{
                    Focusable: true,
                    Ime: TextIme{
                        OnInput: (value string) -> {
                            received = value
                            if let target = other {
                                input.FocusElement(resolver, target)
                            }
                        },
                    },
                },
                Container{Focusable: true},
            }
        )
        other = root.Children[1]
        if !input.FocusElement(resolver, root.Children[0]) {
            return false
        }
        if !input.CommitEditorText(root, "proj") || received != "proj"
        || input.FocusedNode() != other {
            return false
        }
        return !input.CommitEditorText(root, "ignored") && received == "proj"
    }

    @Fact
    public func StaleTextEventsDropAcrossTransfersAndFocusCycles() -> UiTestThread.Check(
        check_StaleTextEventsDropAcrossTransfersAndFocusCycles
    )

    private func check_StaleTextEventsDropAcrossTransfersAndFocusCycles() bool {
        let events = List[string]()
        let root = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                Container{
                    Key: "first",
                    Width: 100,
                    Height: 30,
                    Focusable: true,
                    Ime: TextIme{
                        OnInput: (value string) -> {
                            events.Add("first:text:" + value)
                        },
                        OnComposition: (value TextCompositionEvent) -> {
                            events.Add("first:composition:" + value.Text)
                        },
                        OnCandidates: (value TextCandidateEvent) -> {
                            events.Add("first:candidate:" + value.Candidates[0])
                        },
                        OnCompositionCancel: () -> {
                            events.Add("first:cancel")
                        },
                    },
                },
                Container{
                    Key: "second",
                    Width: 100,
                    Height: 30,
                    Focusable: true,
                    Ime: TextIme{
                        OnInput: (value string) -> {
                            events.Add("second:text:" + value)
                        },
                        OnComposition: (value TextCompositionEvent) -> {
                            events.Add("second:composition:" + value.Text)
                        },
                        OnCandidates: (value TextCandidateEvent) -> {
                            events.Add("second:candidate:" + value.Candidates[0])
                        },
                        OnCompositionCancel: () -> {
                            events.Add("second:cancel")
                        },
                    },
                },
            }
        )
        let resolver = Resolver{}
        let keyboard = InputCoordinator()
        let first = root.Children[0]
        let second = root.Children[1]
        keyboard.FocusElement(resolver, first)
        queueAll(keyboard, "stale-first")
        keyboard.FocusElement(resolver, second)
        queueAll(keyboard, "stale-second")
        keyboard.FocusElement(resolver, first)
        queueAll(keyboard, "final")
        if keyboard.Drain(root, resolver, 0.0, nil) {
            return false
        }
        let expected = []string{"first:text:final", "first:composition:final", "first:candidate:final", "first:cancel",}
        if events.Count != expected.Length {
            return false
        }
        for i in 0 ... expected.Length {
            if events[i] != expected[i] {
                return false
            }
        }
        return true
    }

    @Fact
    public func BuiltInDefaultsPrecedeThrowingObserversAndRetainQueuedSuffix() -> UiTestThread.Check(
        check_BuiltInDefaultsPrecedeThrowingObserversAndRetainQueuedSuffix
    )

    private func check_BuiltInDefaultsPrecedeThrowingObserversAndRetainQueuedSuffix() bool {
        var observerCalls int32
        var throwFirst = true
        let root = Reconciler{Res: Resolver{}}.Mount(
            TextEntry{
                Value: "",
                Ime: TextIme{
                    OnInput: (value string) -> {
                        observerCalls++
                        if throwFirst {
                            throwFirst = false
                            throw InvalidOperationException("observer")
                        }
                    },
                },
            }
        )
        let resolver = Resolver{}
        let keyboard = InputCoordinator()
        keyboard.FocusElement(resolver, root)
        keyboard.QueueText("a")
        keyboard.QueueText("b")
        var threw = false
        try {
            keyboard.Drain(root, resolver, 0.0, nil)
        } catch (error Exception) {
            threw = true
        }
        if !threw || root.Buffer != "a" || observerCalls != 1 {
            return false
        }
        let changed = keyboard.Drain(root, resolver, 0.0, nil)
        return changed && root.Buffer == "ab" && observerCalls == 2
    }

    @Fact
    public func ThrowingPlatformCommitSettlesEditorAndRebuildsOwner() -> UiTestThread.Check(
        check_ThrowingPlatformCommitSettlesEditorAndRebuildsOwner
    )

    private func check_ThrowingPlatformCommitSettlesEditorAndRebuildsOwner() bool {
        let cell = ThrowingEntryCallbackCell{}
        let window = Window{Root: cell, Size: LayoutSize(200, 100),}
        try {
            window.UpdateTree()
            if !cell.Handle.Focus() {
                return false
            }
            window.UpdateTree()
            let input = PlatformInput.For(window)
            input.Refresh()
            var changes int32
            var published = ""
            PlatformInput.For(window).EditorChanged += (snapshot FocusedEditorSnapshot?) -> {
                changes++
                published = snapshot?.Text ?? ""
            }
            window.markFrameRendered()
            var threw = false
            try {
                input.CommitText("x")
            } catch (error Exception) {
                threw = error.Message == "observer"
            }
            if !threw || cell.Value != "x" || PlatformInput.For(window).Editor?.Text != "x"
            || changes != 1 || published != "x" || !window.RenderPending() {
                return false
            }
            window.UpdateTree()
            if window.Tree?.Children[1].Content != "mirror:x" {
                return false
            }
            cell.ThrowOnChange = false
            if !input.CommitText("y") {
                return false
            }
            window.UpdateTree()
            return cell.Value == "xy" && PlatformInput.For(window).Editor?.Text == "xy"
            && window.Tree?.Children[1].Content == "mirror:xy" && published == "xy"
        } finally {
            window.Close()
        }
    }

    @Fact
    public func UnavailableOrRemovedFocusedClientsDropQueuedText() -> UiTestThread.Check(
        check_UnavailableOrRemovedFocusedClientsDropQueuedText
    )

    private func check_UnavailableOrRemovedFocusedClientsDropQueuedText() bool {
        var calls int32
        let root = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Width: 100,
                Height: 30,
                Focusable: true,
                Ime: TextIme{
                    OnInput: (value string) -> {
                        calls++
                    },
                },
            }
        )
        let replacement = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Width: 100,
                Height: 30,
                Focusable: true,
                Ime: TextIme{
                    OnInput: (value string) -> {
                        calls++
                    },
                },
            }
        )
        let resolver = Resolver{}
        let input = InputCoordinator()
        if !input.FocusElement(resolver, root) {
            return false
        }
        input.QueueText("disabled")
        root.Disabled = true
        input.AfterTreeUpdated(root, resolver, true)
        input.Drain(root, resolver, 0.0, nil)
        if calls != 0 || input.FocusedNode() != nil {
            return false
        }

        root.Disabled = false
        if !input.FocusElement(resolver, root) {
            return false
        }
        input.QueueText("hidden")
        root.Visibility = Visibility.Hidden
        input.AfterTreeUpdated(root, resolver, true)
        input.Drain(root, resolver, 0.0, nil)
        if calls != 0 || input.FocusedNode() != nil {
            return false
        }

        root.Visibility = Visibility.Visible
        if !input.FocusElement(resolver, root) {
            return false
        }
        input.QueueText("removed")
        input.AfterTreeUpdated(replacement, resolver, true)
        input.Drain(replacement, resolver, 0.0, nil)
        return calls == 0 && input.FocusedNode() == nil
    }

    @Fact
    public func TextCallbackStateStaysAbsentUntilConfigured() -> UiTestThread.Check(
        check_TextCallbackStateStaysAbsentUntilConfigured
    )

    private func check_TextCallbackStateStaysAbsentUntilConfigured() bool {
        let plain = Container{Width: 10, Height: 10}
        if plain.HasSparseInputState || TextInputCallbacks.HasBlobCallbacks(plain) {
            return false
        }
        let keyboard = Container{Width: 10, Height: 10, Focusable: true, OnKeyDown: (value KeyEvent) -> false,}
        if TextInputCallbacks.HasBlobCallbacks(keyboard) {
            return false
        }
        let keyboardNode = Reconciler{Res: Resolver{}}.Mount(keyboard)
        if TextInputCallbacks.HasNodeCallbacks(keyboardNode) {
            return false
        }
        let text = Container{Width: 10, Height: 10, Focusable: true, Ime: TextIme{OnInput: (value string) -> { }},}
        if !text.HasSparseInputState || !TextInputCallbacks.HasBlobCallbacks(text) {
            return false
        }
        let textNode = Reconciler{Res: Resolver{}}.Mount(text)
        return textNode.HasSparseInputState && TextInputCallbacks.HasNodeCallbacks(textNode)
    }

    @Fact
    public func SameDiffKeyboardAndTextCallbacksStaySynchronized() -> UiTestThread.Check(
        check_SameDiffKeyboardAndTextCallbacksStaySynchronized
    )

    private func check_SameDiffKeyboardAndTextCallbacksStaySynchronized() bool {
        var keyCalls int32
        var text = ""
        let resolver = Resolver{}
        let rec = Reconciler{Res: resolver}
        var root = rec.Mount(Container{Key: "client", Width: 100, Height: 30, Focusable: true})
        root = rec.Diff(
            root,
            Container{
                Key: "client",
                Width: 100,
                Height: 30,
                Focusable: true,
                OnKeyDown: (value KeyEvent) -> {
                    keyCalls = keyCalls + 1
                    return false
                },
                Ime: TextIme{
                    OnInput: (value string) -> {
                        text = "first:" + value
                    },
                },
            }
        )
        let input = InputCoordinator()
        input.FocusElement(resolver, root)
        input.QueueKeyPress(Key.A, KeyModifiers{})
        input.QueueKeyRelease(Key.A)
        input.QueueText("a")
        input.Drain(root, resolver, 0.0, nil)
        if keyCalls != 1 || text != "first:a" {
            return false
        }

        root = rec.Diff(
            root,
            Container{
                Key: "client",
                Width: 100,
                Height: 30,
                Focusable: true,
                OnKeyDown: (value KeyEvent) -> {
                    keyCalls = keyCalls + 10
                    return false
                },
                Ime: TextIme{
                    OnInput: (value string) -> {
                        text = "newest:" + value
                    },
                },
            }
        )
        input.QueueKeyPress(Key.B, KeyModifiers{})
        input.QueueKeyRelease(Key.B)
        input.QueueText("b")
        input.Drain(root, resolver, 0.0, nil)
        NodeLifecycle.DisposeTree(root)
        return keyCalls == 11 && text == "newest:b"
    }

    @Fact
    public func MountedCustomContainerContract() -> UiTestThread.Check(check_MountedCustomContainerContract)

    private func check_MountedCustomContainerContract() bool {
        let cell = MountedTextClientCell{}
        let window = Window{Root: cell, Size: LayoutSize(160, 90),}
        window.Open()
        try {
            window.UpdateTree()
            let area = ElementRect{X: 8.0, Y: 12.0, Width: 40.0, Height: 18.0}
            if !cell.First.Focus() {
                return false
            }
            let nativeTextInput = window.NativeTextInputActiveForTest()
            if cell.First.SetTextInputArea(area) != nativeTextInput {
                return false
            }
            window.QueueTextInputForTest("commit")
            window.QueueCompositionForTest("a😀b", 1, 2)
            window.QueueCandidatesForTest([]string{"one", "two"}, 0, true)
            window.QueueCompositionCancelForTest()
            window.DrainTextInputForTest()
            if cell.Committed != "commit" || cell.Composition != "a😀b" || cell.SelectionStart != 1
            || cell.SelectionLength != 2 || cell.Candidate != "one" || !cell.Horizontal
            || cell.Cancellations != 1 {
                return false
            }
            if !cell.Second.Focus() || cell.First.SetTextInputArea(area)
            || cell.Second.SetTextInputArea(area) != nativeTextInput {
                return false
            }
            cell.FirstAttached = false
            cell.RequestRebuild()
            window.UpdateTree()
            if cell.First.SetTextInputArea(area)
            || cell.Second.SetTextInputArea(area) != nativeTextInput {
                return false
            }
            window.Close()
            return !cell.Second.SetTextInputArea(area)
        } finally {
            if window.IsOpen {
                window.Close()
            }
        }
    }

    @Fact
    public func NativeTextInputLifecycleContract() -> UiTestThread.Check(check_NativeTextInputLifecycleContract)

    private func check_NativeTextInputLifecycleContract() bool {
        let cell = NativeTextInputLifecycleCell{}
        let window = Window{Root: cell, Size: LayoutSize(180, 120),}
        window.Open()
        try {
            window.UpdateTree()
            if window.NativeTextInputActiveForTest() {
                return false
            }
            if !cell.First.Focus() {
                return false
            }
            if !window.NativeTextInputActiveForTest() {
                if !cell.Second.Focus() || window.NativeTextInputActiveForTest() {
                    return false
                }
                if !cell.Entry.Focus() || window.NativeTextInputActiveForTest() {
                    return false
                }
                if !cell.Editor.Focus() || window.NativeTextInputActiveForTest() {
                    return false
                }
                if !cell.Plain.Focus() || window.NativeTextInputActiveForTest() {
                    return false
                }
                window.Close()
                return !window.NativeTextInputActiveForTest()
            }
            if !cell.Second.Focus() || !window.NativeTextInputActiveForTest() {
                return false
            }
            if !cell.Entry.Focus() || !window.NativeTextInputActiveForTest() {
                return false
            }
            if !cell.Editor.Focus() || !window.NativeTextInputActiveForTest() {
                return false
            }
            if !cell.Plain.Focus() || window.NativeTextInputActiveForTest() {
                return false
            }

            if !cell.First.Focus() || !window.NativeTextInputActiveForTest() {
                return false
            }
            cell.FirstTextEnabled = false
            cell.RequestRebuild()
            window.UpdateTree()
            if window.NativeTextInputActiveForTest() {
                return false
            }
            cell.FirstTextEnabled = true
            cell.RequestRebuild()
            window.UpdateTree()
            if !window.NativeTextInputActiveForTest() {
                return false
            }

            cell.FirstHidden = true
            cell.RequestRebuild()
            window.UpdateTree()
            if window.NativeTextInputActiveForTest() {
                return false
            }
            cell.FirstHidden = false
            cell.RequestRebuild()
            window.UpdateTree()
            if !cell.First.Focus() || !window.NativeTextInputActiveForTest() {
                return false
            }

            cell.FirstDisabled = true
            cell.RequestRebuild()
            window.UpdateTree()
            if window.NativeTextInputActiveForTest() {
                return false
            }
            cell.FirstDisabled = false
            cell.RequestRebuild()
            window.UpdateTree()
            if !cell.First.Focus() || !window.NativeTextInputActiveForTest() {
                return false
            }

            cell.FirstAttached = false
            cell.RequestRebuild()
            window.UpdateTree()
            if window.NativeTextInputActiveForTest() {
                return false
            }
            if !cell.Second.Focus() || !window.NativeTextInputActiveForTest() {
                return false
            }
            window.NativeFocusLostForTest()
            if window.NativeTextInputActiveForTest() {
                return false
            }
            if !cell.Second.Focus() || !window.NativeTextInputActiveForTest() {
                return false
            }
            window.Close()
            return !window.NativeTextInputActiveForTest()
        } finally {
            if window.IsOpen {
                window.Close()
            }
        }
    }

    private func queueAll(keyboard InputCoordinator, value string) {
        keyboard.QueueText(value)
        keyboard.QueueComposition(value, 0, value.Length)
        keyboard.QueueCompositionCandidates([]string{value}, 0, false)
        keyboard.QueueCompositionCancel()
    }
}

internal class ThrowingEntryCallbackCell : Cell {
    internal let Handle ElementHandle = ElementHandle{}
    internal var Value string = ""
    internal var ThrowOnChange bool = true

    protected override func Build() Blob -> Container(){
        TextEntry{
            Handle: Handle,
            Width: 160,
            Height: 30,
            Value: Value,
            OnChange: (value string) -> {
                Value = value
                Rebuild()
                if ThrowOnChange {
                    throw InvalidOperationException("observer")
                }
            },
        },
        Text{Content: "mirror:" + Value},
    }
}

internal class MountedTextClientCell : Cell {
    internal let First ElementHandle
    internal let Second ElementHandle
    internal var FirstAttached bool
    internal var Committed string
    internal var Composition string
    internal var SelectionStart int32
    internal var SelectionLength int32
    internal var Candidate string
    internal var Horizontal bool
    internal var Cancellations int32

    init() {
        First = ElementHandle{}
        Second = ElementHandle{}
        FirstAttached = true
        Committed = ""
        Composition = ""
        Candidate = ""
    }

    protected override func Build() Blob {
        let root = Container(){.Width: 160, .Height: 90,}
        if FirstAttached {
            root.Children.Add(
                Container{
                    Key: "custom-first",
                    Handle: First,
                    Width: 70,
                    Height: 30,
                    Focusable: true,
                    Ime: TextIme{
                        OnInput: (value string) -> {
                            Committed = value
                        },
                        OnComposition: (value TextCompositionEvent) -> {
                            Composition = value.Text
                            SelectionStart = value.SelectionStart
                            SelectionLength = value.SelectionLength
                        },
                        OnCandidates: (value TextCandidateEvent) -> {
                            Candidate = value.Candidates.Count == 0 ? "" : value.Candidates[0]
                            Horizontal = value.Horizontal
                        },
                        OnCompositionCancel: () -> {
                            Cancellations = Cancellations + 1
                        },
                    },
                }
            )
        }
        root.Children.Add(
            Container{
                Key: "custom-second",
                Handle: Second,
                Width: 70,
                Height: 30,
                Focusable: true,
                Ime: TextIme{OnInput: (value string) -> { }},
            }
        )
        return root
    }
}

internal class NativeTextInputLifecycleCell : Cell {
    internal let First ElementHandle
    internal let Second ElementHandle
    internal let Entry ElementHandle
    internal let Editor ElementHandle
    internal let Plain ElementHandle
    internal let Document TextDocument
    internal let Controller TextEditorController
    internal var FirstAttached bool
    internal var FirstTextEnabled bool
    internal var FirstHidden bool
    internal var FirstDisabled bool

    init() {
        First = ElementHandle{}
        Second = ElementHandle{}
        Entry = ElementHandle{}
        Editor = ElementHandle{}
        Plain = ElementHandle{}
        Document = TextDocument{}
        Controller = TextEditorController(Document)
        FirstAttached = true
        FirstTextEnabled = true
    }

    protected override func Build() Blob {
        let root = Container(){.Width: 180, .Height: 120,}
        if FirstAttached {
            let callback Action[string]? = FirstTextEnabled ? func (value string) { } : nil
            root.Children.Add(
                Container{
                    Key: "generic-first",
                    Handle: First,
                    Width: 80,
                    Height: 20,
                    Focusable: true,
                    Disabled: FirstDisabled,
                    Visibility: FirstHidden ? Visibility.Hidden : Visibility.Visible,
                    Ime: callback != nil ? TextIme{OnInput: callback} : nil,
                }
            )
        }
        root.Children.Add(
            Container{
                Key: "generic-second",
                Handle: Second,
                Width: 80,
                Height: 20,
                Focusable: true,
                Ime: TextIme{OnInput: (value string) -> { }},
            }
        )
        root.Children.Add(TextEntry{Key: "entry", Handle: Entry, Width: 80, Height: 20})
        let editor = TextEditor(){Controller = Controller, Key = "editor", Handle = Editor, Width = 80, Height = 20,}
        root.Children.Add(editor)
        root.Children.Add(Container{Key: "plain", Handle: Plain, Width: 80, Height: 20, Focusable: true})
        return root
    }
}
