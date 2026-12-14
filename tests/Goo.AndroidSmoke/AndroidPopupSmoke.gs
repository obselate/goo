package GooAndroidSmokeApp

import Android.Util
import Goo
import Goo.Android
import GooAndroidSmoke
import PopupWindow = Goo.PopupWindow
import System

internal shared class AndroidPopupSmoke {
    internal func TryRun(view GooView) bool {
        if !view.Window.IsVisible || view.Width <= 0 || view.Height <= 0 {
            return false
        }
        let originalScale = view.Window.UiScale
        let density = Math.Max(view.Resources?.DisplayMetrics?.Density ?? 1f, 0.1f)
        let Logical = (size int32) -> int32(
            Math.Round(Math.Ceiling(float64(size) * float64(density)) / float64(density))
        )
        var stage = -1
        var nestedClosed = false
        var completed = false
        var tooltip PopupWindow? = nil
        var nested PopupWindow? = nil
        var menu PopupWindow? = nil
        var timer IDisposable? = nil

        let OpenMenu = () -> {
            let popup = PopupWindow(view.Window, SmokeApplication.CreatePopupRoot(), PopupKind.Menu)
            menu = popup
            popup.Dismissed += (reason PopupDismissReason) -> {
                Require(
                    reason == PopupDismissReason.OwnerHidden && !popup.IsOpen,
                    "Owner pause left a native menu open."
                )
                popup.Dispose()
                view.Resume()
                view.Window.UiScale = originalScale
                completed = true
                timer?.Dispose()
                Log.Info(
                    "GooPopupSmoke",
                    "PASS tooltip_render scale placement nested_close menu_focus owner_pause teardown"
                )
            }
            Require(popup.Open(Anchor(8.0), LayoutSize(120, 80)).Status == PopupStatus.Opened, "Native menu popup did not open.")
        }

        let StartPopups = () -> {
            stage = 0
            view.Window.UiScale = 1.5f
            let created = PopupWindow(view.Window, SmokeApplication.CreatePopupRoot(), PopupKind.Tooltip)
            tooltip = created
            created.Dismissed += (reason PopupDismissReason) -> {
                Require(
                    reason == PopupDismissReason.Programmatic && nestedClosed && nested?.IsOpen == false,
                    "Nested popup did not retire before its parent."
                )
                nested?.Dispose()
                created.Dispose()
                OpenMenu()
            }
            Require(created.Open(Anchor(8.0), LayoutSize(120, 80)).Status == PopupStatus.Opened, "Tooltip did not open.")
        }

        timer = view.Window.Every(16.0, () -> {
            if stage == 0 {
                guard let current = tooltip else { return }
                let metrics = current.Metrics
                if metrics.FramebufferWidth <= 0 { return }
                Require(
                    metrics.NativeWidth == Logical(180) &&
                        metrics.NativeHeight == Logical(120) &&
                        !current.IsFocused,
                    "Tooltip scale or passive rendering failed."
                )
                stage = 1
                Require(
                    current.UpdatePlacement(Anchor(12.0), LayoutSize(160, 90)) == WindowOperationResult.Accepted,
                    "Popup placement update failed."
                )
            } else if stage == 1 {
                guard let current = tooltip else { return }
                let metrics = current.Metrics
                if metrics.NativeWidth != Logical(240) || metrics.NativeHeight != Logical(135) { return }
                stage = 2
                let child = PopupWindow(current, SmokeApplication.CreatePopupRoot(), PopupKind.Tooltip)
                nested = child
                child.Dismissed += (reason PopupDismissReason) -> {
                    Require(reason == PopupDismissReason.Programmatic, "Nested popup lost its dismissal reason.")
                    nestedClosed = true
                }
                Require(child.Open(Anchor(4.0), LayoutSize(60, 40)).Status == PopupStatus.Opened, "Nested tooltip did not open.")
            } else if stage == 2 {
                guard let child = nested, let current = tooltip else { return }
                if child.Metrics.FramebufferWidth <= 0 { return }
                stage = 3
                current.Close()
            } else if stage == 3 {
                guard let current = menu else { return }
                if current.Metrics.FramebufferWidth <= 0 || !current.IsFocused { return }
                stage = 4
                timer?.Dispose()
                view.Pause()
            }
        })

        view.Window.After(15000.0, () -> Require(completed, "Android popup lifecycle timed out."))
        AndroidExternalImageSmoke.VerifyAsync(view.Window).ContinueWith(task -> {
            view.Window.Post(() -> {
                if task.IsFaulted { throw task.Exception!!.GetBaseException() }
                StartPopups()
            })
        })
        return true
    }

    private func Anchor(value float64) ElementRect -> ElementRect{X: value, Y: value, Width: 4.0, Height: 4.0}

    private func Require(value bool, message string) {
        if !value {
            throw InvalidOperationException(message)
        }
    }
}
