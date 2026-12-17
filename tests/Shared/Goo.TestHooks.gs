package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import System.Diagnostics
import System.Numerics
import System.Threading.Tasks

internal partial class TextShaping {
    shared {
        internal func FallbackPreloadForTests() Task {
            lock PrimaryFacesLock {
                return fallbackPreload
            }
        }
    }
}

public sealed partial class PopupWindow {
    internal prop HostedWindowForTest Window {
        get -> window
    }
    internal func ResolveSizeForTest(size LayoutSize?, maximum LayoutSize?) LayoutSize -> resolveSize(size, maximum)
    internal prop RootSizeForTest LayoutSize {
        get -> LayoutSize(float64(window.Tree?.Rect.W ?? 0), float64(window.Tree?.Rect.H ?? 0))
    }

    internal func LayoutForTest(size LayoutSize) {
        window.Size = size
        window.UpdateTree()
    }
}

internal partial class EmbeddedWindowBridge {
    internal func ReportOcclusionForTest(value WindowOcclusion) {
        OcclusionChanged?.Invoke(value)
    }
}

public partial class Window {
    internal prop InputForTest InputCoordinator {
        get -> input
    }
    internal prop ResolverForTest Resolver {
        get -> resolver
    }
    internal prop HostForTest WindowHost? {
        get -> host
        set {
            host = value
        }
    }
    internal prop WindowTargetForTest WindowRenderTarget? {
        get -> windowTarget
        set {
            windowTarget = value
        }
    }
    internal prop NativeModalForTest NativeModalLease? {
        get -> nativeModal
        set {
            nativeModal = value
        }
    }
    internal prop KeyPressedCallbacksForTest Action[Key, KeyModifiers]? {
        get -> notifications.KeyPressedCallbacks
    }

    internal func OpenForTest() {
        IsOpen = true
    }

    internal func DrainTimersForTest(nowTicks float64) {
        drainTimers(nowTicks)
    }

    internal func QueueTextInputForTest(value string) {
        input.QueueText(value)
    }

    internal func QueueCompositionForTest(value string, selectionStart int32, selectionLength int32) {
        input.QueueComposition(value, selectionStart, selectionLength)
    }

    internal func QueueCandidatesForTest(values IReadOnlyList[string], selected int32, horizontal bool) {
        input.QueueCompositionCandidates(values, selected, horizontal)
    }

    internal func QueueCompositionCancelForTest() {
        input.QueueCompositionCancel()
    }

    internal func DrainTextInputForTest() bool -> input.Drain(node, resolver, timeS, nil)

    internal func NativeTextInputActiveForTest() bool -> host?.IsTextInputActive == true

    internal func NativeFocusLostForTest() {
        input.FocusLost(node, resolver)
    }

    internal func SetWindowReadFixtureFocus(value bool) {
        IsFocused = value
    }

    internal func SetWindowReadFixturePreferences(value PlatformPreferences) {
        applyPreferences(value)
    }

    internal func SetWindowReadFixtureScale(value int32) {
        dpi = DpiScale(width, height, width * value, height * value)
    }

    internal func AttachHostForTest(stub WindowHost) {
        host = stub
        configureHost(stub)
        input.Attach(stub)
        IsOpen = true
    }

    internal func DetachHostForTest() {
        host = nil
        IsOpen = false
    }

    internal func AccessibilityHasDemandForTest() bool -> hasDemand()

    internal func MarkAccessibilityDirtyForTest() {
        accessibility?.MarkDirty()
    }

    internal func DrainQueuedInputForTest() bool {
        let changed = input.Drain(node, resolver, timeS, nil)
        if changed {
            accessibility?.MarkDirty()
            resolver.VisualDirty = true
        }
        return changed
    }

    internal func QueueAccessibilityKeyForTest(key Key) {
        input.QueueKeyPress(key, KeyModifiers{})
    }

    internal func NormalPassesForFixture() int32 -> layout.NormalPasses

    internal func SetDisplayScaleForTest(value float32) {
        dpi = Vector2(value, value)
    }

    internal func PortalLayoutNeedsForTest() bool {
        guard let root = node else {
            return false
        }
        return layout.NeedsLayout(root, portalRoot, float32(NativeLogicalWidth), float32(NativeLogicalHeight))
    }

    internal func SchedulerIdleElapsedForTest(elapsed float64) {
        schedulerLastTicks = float64(Stopwatch.GetTimestamp()) - elapsed * float64(Stopwatch.Frequency)
    }
}

private func hook_ApplyAllDefaults(n Node) -> ApplyAllDefaults(n)

private func hook_boxShadowAt(value[]?BoxShadow, index int32) BoxShadow -> boxShadowAt(value, index)

private func hook_boxShadowCount(value[]?BoxShadow) int32 -> boxShadowCount(value)

private func hook_canReceiveInput(n Node) bool -> canReceiveInput(n)

private func hook_defaultSelectionColor() Color -> defaultSelectionColor()

private func hook_hitActivate(root Node?, target Node) bool -> hitActivate(root, target)

private func hook_hitChainInto(n Node, x float32, y float32, sink List[NodeMount]) -> hitChainInto(n, x, y, sink)

private func hook_hitTopmost(
    root Node,
    x float32,
    y float32,
    semantics AccessibilityManager? = nil
) Node? -> hitTopmost(root, x, y, semantics)

private func hook_horizontalScrollThumb(n Node, out geometry ScrollThumbGeometry) bool -> horizontalScrollThumb(
    n,
    out geometry
)

private func hook_makeTransitionSelection(values[]TransitionProperty) StyleMask -> makeTransitionSelection(values)

private func hook_maxScrollX(n Node) float32 -> maxScrollX(n)

private func hook_maxScrollY(n Node) float32 -> maxScrollY(n)

private func hook_readField(n Node, f StyleField) StyleEntry -> readField(n, f)

private func hook_samePath(left VectorPath, right VectorPath) bool -> samePath(left, right)

private func hook_sameStyleEntry(left StyleEntry, right StyleEntry) bool -> sameStyleEntry(left, right)

private func hook_scrollViewportHeight(n Node) float32 -> scrollViewportHeight(n)

private func hook_scrollViewportWidth(n Node) float32 -> scrollViewportWidth(n)

private func hook_styleMaskEmpty(mask StyleMask) bool -> styleMaskEmpty(mask)

private func hook_textShadowAt(value[]?BoxShadow, index int32) TextShadow -> textShadowAt(value, index)

private func hook_textShadowCount(value[]?BoxShadow) int32 -> textShadowCount(value)

private func hook_transitionSelected(selection StyleMask, field StyleField) bool -> transitionSelected(selection, field)

private func hook_transitionSelectionProperties(
    selection StyleMask
)[]TransitionProperty -> transitionSelectionProperties(selection)

private func hook_verticalScrollThumb(n Node, out geometry ScrollThumbGeometry) bool -> verticalScrollThumb(
    n,
    out geometry
)

private func hook_verticalScrollbarGutter(n Node) float32 -> verticalScrollbarGutter(n)

internal shared class GooTestInternals {
    internal func ApplyAllDefaults(n Node) -> hook_ApplyAllDefaults(n)

    internal func boxShadowAt(value[]?BoxShadow, index int32) BoxShadow -> hook_boxShadowAt(value, index)

    internal func boxShadowCount(value[]?BoxShadow) int32 -> hook_boxShadowCount(value)

    internal func canReceiveInput(n Node) bool -> hook_canReceiveInput(n)

    internal func defaultSelectionColor() Color -> hook_defaultSelectionColor()

    internal func hitActivate(root Node?, target Node) bool -> hook_hitActivate(root, target)

    internal func hitChainInto(n Node, x float32, y float32, sink List[NodeMount]) -> hook_hitChainInto(n, x, y, sink)

    internal func hitTopmost(
        root Node,
        x float32,
        y float32,
        semantics AccessibilityManager? = nil
    ) Node? -> hook_hitTopmost(root, x, y, semantics)

    internal func horizontalScrollThumb(n Node, out geometry ScrollThumbGeometry) bool -> hook_horizontalScrollThumb(
        n,
        out geometry
    )

    internal func makeTransitionSelection(values[]TransitionProperty) StyleMask -> hook_makeTransitionSelection(values)

    internal func maxScrollX(n Node) float32 -> hook_maxScrollX(n)

    internal func maxScrollY(n Node) float32 -> hook_maxScrollY(n)

    internal func readField(n Node, f StyleField) StyleEntry -> hook_readField(n, f)

    internal func samePath(left VectorPath, right VectorPath) bool -> hook_samePath(left, right)

    internal func sameStyleEntry(left StyleEntry, right StyleEntry) bool -> hook_sameStyleEntry(left, right)

    internal func scrollViewportHeight(n Node) float32 -> hook_scrollViewportHeight(n)

    internal func scrollViewportWidth(n Node) float32 -> hook_scrollViewportWidth(n)

    internal func styleMaskEmpty(mask StyleMask) bool -> hook_styleMaskEmpty(mask)

    internal func textShadowAt(value[]?BoxShadow, index int32) TextShadow -> hook_textShadowAt(value, index)

    internal func textShadowCount(value[]?BoxShadow) int32 -> hook_textShadowCount(value)

    internal func transitionSelected(selection StyleMask, field StyleField) bool -> hook_transitionSelected(
        selection,
        field
    )

    internal func transitionSelectionProperties(
        selection StyleMask
    )[]TransitionProperty -> hook_transitionSelectionProperties(selection)

    internal func verticalScrollThumb(n Node, out geometry ScrollThumbGeometry) bool -> hook_verticalScrollThumb(
        n,
        out geometry
    )

    internal func verticalScrollbarGutter(n Node) float32 -> hook_verticalScrollbarGutter(n)
}
