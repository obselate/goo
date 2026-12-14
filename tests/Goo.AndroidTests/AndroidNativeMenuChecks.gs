package GooAndroidTestsApp

import Android.App
import Android.Util
import Goo
import Goo.Android
import System
import System.Threading.Tasks

internal shared class AndroidNativeMenuChecks {
    internal func TryRun(view GooView, finishActivity Activity? = nil) bool {
        if !view.IsAttachedToWindow || !view.Window.IsVisible || view.Width == 0 || view.Height == 0 {
            return false
        }
        if finishActivity != nil {
            let closing = view.Window.ShowContextMenuAsync(
                Point(),
                []NativeMenuItem{NativeMenuItem{Id: "finish", Text: "Activity closes this menu"}}
            )
            closing.ContinueWith(
                _ -> {
                    let chosen = closing.GetAwaiter().GetResult()
                    Log.Info(
                        "GooNativeMenus",
                        if chosen == nil {
                            "passed activity-close"
                        } else {
                            "failed activity-close " + chosen
                        }
                    )
                }
            )
            view.PostDelayed(finishActivity.Finish, 500)
            return true
        }
        view.Window.MenuBar = []NativeMenuItem{}
        Check(
            view.Window.MenuBar.Count == 0,
            "Android desktop bar must be empty"
        )
        let shortcut = view.Window.ShowContextMenuAsync(
            Point(),
            []NativeMenuItem{
                NativeMenuItem{
                    Id: "shortcut",
                    Text: "Shortcut",
                    Shortcut: NativeMenuShortcut{Key: "s", Modifiers: KeyModifiers.Ctrl}
                }
            }
        )
        Check(
            shortcut.IsCompleted && shortcut.Result == nil,
            "Android shortcuts must be rejected"
        )
        let selected = view.Window.ShowContextMenuAsync(
            Point{X: 12.0, Y: 20.0},
            []NativeMenuItem{
                NativeMenuItem{
                    Id: "actions",
                    Text: "Actions",
                    Items: []NativeMenuItem{
                        NativeMenuItem{Id: "select", Text: "Select", Checked: true},
                        NativeMenuItem{Separator: true},
                        NativeMenuItem{Id: "disabled", Text: "Disabled", Enabled: false}
                    }
                }
            }
        )
        Check(
            view.Window
                .ShowContextMenuAsync(Point(), []NativeMenuItem{})
                .Result == nil,
            "Conflicting context menu must return nil"
        )
        Log.Info("GooNativeMenus", "selection-ready")
        selected.ContinueWith(
            _ -> view.Post(
                () -> {
                    Check(
                        selected.GetAwaiter().GetResult() == "select",
                        "Native selection ID"
                    )
                    let cancelled = view.Window.ShowContextMenuAsync(
                        Point(),
                        []NativeMenuItem{NativeMenuItem{Id: "cancel", Text: "Cancel this menu with Back"}}
                    )
                    Log.Info("GooNativeMenus", "cancellation-ready")
                    cancelled.ContinueWith(
                        _ -> view.Post(
                            () -> {
                                Check(
                                    cancelled.GetAwaiter().GetResult() == nil,
                                    "Native cancellation"
                                )
                                let closing = view.Window.ShowContextMenuAsync(
                                    Point(),
                                    []NativeMenuItem{NativeMenuItem{Id: "close", Text: "Owner closes this menu"}}
                                )
                                let _ = Goo.Application.Post(() -> view.Window.RequestClose())
                                closing.ContinueWith(
                                    _ -> view.Post(
                                        () -> {
                                            Check(
                                                closing.GetAwaiter().GetResult() == nil,
                                                "Owner-close completion"
                                            )
                                            Log.Info(
                                                "GooNativeMenus",
                                                "passed selection cancellation busy shortcuts owner-close"
                                            )
                                        }
                                    )
                                )
                            }
                        )
                    )
                }
            )
        )
        return true
    }

    private func Check(condition bool, message string) {
        if !condition {
            throw InvalidOperationException(message)
        }
    }
}
