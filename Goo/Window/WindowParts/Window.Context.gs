package Goo

import Goo.Embedding
import System.Collections.Generic

/// Owns retained typed context values and their window lifecycle.
public partial class Window {
    private var contextValues Dictionary[object, ContextFrame]?
    private var trackedState WindowDependency[WindowState]?
    private var trackedFocus WindowDependency[bool]?
    private var trackedSize WindowDependency[LayoutSize]?
    private var trackedWidth WindowDependency[int32]?
    private var trackedHeight WindowDependency[int32]?
    private var trackedScale WindowDependency[float64]?
    private var trackedPixelScale WindowDependency[float64]?
    private var trackedPreferences WindowDependency[PlatformPreferences]?
    private var trackedSafeAreaInsets WindowDependency[Edges]?
    private var trackedKeyboardInsets WindowDependency[Edges]?
    private var trackedTitlebarControlsRect WindowDependency[ElementRect?]?
    internal var trackedModifiers WindowDependency[KeyModifiers]?
    internal var trackedEditsText WindowDependency[bool]?
    internal var trackedEditor WindowDependency[FocusedEditorSnapshot?]?
    internal var trackedSelection WindowDependency[TextSelection?]?
    internal var trackedSelectedText WindowDependency[string]?

    internal func TrackWindowValue[T any](ref dependency WindowDependency[T]?, value T) T {
        if let reader = StateDependency.Reader() {
            dependency ??= WindowDependency[T](value)
            dependency!!.Read(reader)
        }
        return value
    }

    private func SyncWindowValues() {
        trackedState?.Sync(state)
        trackedFocus?.Sync(isFocused)
        trackedSize?.Sync(CurrentSize)
        trackedWidth?.Sync(nativeLogicalSize(host?.LogicalWidth ?? width))
        trackedHeight?.Sync(nativeLogicalSize(host?.LogicalHeight ?? height))
        trackedScale?.Sync(EffectiveUiScale)
        trackedPixelScale?.Sync(float64(dpi.X) * NativeScale)
        trackedPreferences?.Sync(preferences)
        trackedSafeAreaInsets?.Sync(currentSafeAreaInsets())
        trackedKeyboardInsets?.Sync(currentKeyboardInsets())
        trackedTitlebarControlsRect?.Sync((host as SdlHost?)?.TitlebarControlsRect)
        trackedModifiers?.Sync(modifiers)
        SyncWindowFocus()
    }

    private func SyncWindowFocus() {
        SyncWindowFocus(if trackedEditor != nil { input.EditorSnapshot() } else { nil },
            if trackedSelection != nil { input.EditorSelection() } else { nil })
    }

    internal func SyncWindowFocus(editor FocusedEditorSnapshot?, selection TextSelection?) {
        trackedEditsText?.Sync(WindowInput.TargetEditsText(input.FocusedNode()))
        trackedEditor?.Sync(editor)
        trackedSelection?.Sync(selection)
        if let selected = trackedSelectedText { selected.Sync(input.SelectedText()) }
    }

    internal func RequireContextThread() {
        requireUiThread("Context")
    }

    internal func ContextValue(key object) ContextFrame? {
        if let values = contextValues {
            if values.TryGetValue(key, out var value) {
                return value
            }
        }
        return nil
    }

    internal func EnsureContextSlot(key object, value ContextFrame) {
        let values = contextValues ?? Dictionary[object, ContextFrame]()
        contextValues = values
        value.Owner = this
        values.Add(key, value)
    }

    internal func AddContextValue(key object, value ContextFrame) {
        EnsureContextSlot(key, value)
        InvalidateVirtualContexts(value, false)
    }

    internal func InvalidateVirtualContexts(frame ContextFrame, lineageChanged bool) {
        if Virtualization.ActiveCount == 0 {
            return
        }
        guard let root = node else {
            return
        }
        for candidate in layout.ScrollNodes(root) {
            if let state = Virtualization.State(candidate) {
                if state.ContextAffected(frame, lineageChanged) {
                    state.InvalidateContext()
                }
            }
        }
    }

    internal func ContextVirtualInvalidated() {
        enqueueRetainedInvalidation(ReconcileEffects.Layout)
    }

    private func ClearContextValues() {
        if let values = contextValues {
            for entry in values {
                entry.Value.Clear()
            }
            values.Clear()
        }
        contextValues = nil
    }
}

internal class WindowDependency[T any] {
    private var current T
    private let dependency StateDependency = StateDependency()

    internal init(value T) { current = value }

    internal func Read(reader object) { dependency.Read(reader) }

    internal func Sync(value T) {
        if EqualityComparer[T].Default.Equals(current, value) { return }
        current = value
        let previous = LayoutOrigin.Current
        LayoutOrigin.Current = LayoutCause.Environment
        try { dependency.Changed() }
        finally { LayoutOrigin.Current = previous }
    }
}
