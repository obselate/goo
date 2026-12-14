package GooAndroidTestsApp

import Android.App
import Android.Content.PM
import Android.Util
import Goo
import Goo.Android
import GooAndroidTests
import System

@Activity(
    Name = "org.goo.androidtests.MainActivity",
    Label = "Goo Vulkan tests",
    MainLauncher = true,
    Exported = true,
    ConfigurationChanges = ConfigChanges.Density | ConfigChanges.SmallestScreenSize | ConfigChanges.ScreenSize | ConfigChanges.ScreenLayout | ConfigChanges.Orientation | ConfigChanges.KeyboardHidden
)
class MainActivity : GooActivity {
    private var inputTestStarted bool
    private var menuTestStarted bool
    private var popupTestStarted bool
    internal prop NativeView GooView -> GooView
    protected override func CreateWindow() Window -> if Intent?.GetBooleanExtra("goo.gesture_test", false) == true {
        Window{Root: GestureCheckScene(), Background: Color.Rgb(17, 24, 39)}
    } else if Intent?.GetBooleanExtra("goo.accessibility_roles", false) == true {
        Window{Root: TestApplication.CreateAccessibilityRoot()}
    } else {
        TestApplication.CreateWindow()
    }

    protected override func OnResume() {
        base.OnResume()
        if !popupTestStarted && Intent?.GetBooleanExtra("goo.popup_test", false) == true {
            popupTestStarted = true
            GooView.PostDelayed(() -> RunPopupTest(0), 100)
        } else if !inputTestStarted && Intent?.GetBooleanExtra("goo.input_test", false) == true {
            inputTestStarted = true
            GooView.PostDelayed(() -> RunInputTest(0), 100)
        }
        if !menuTestStarted && Intent is {} intent && intent.GetBooleanExtra("goo.native_menu_test", false) {
            menuTestStarted = true
            let destroy = intent.GetBooleanExtra("goo.native_menu_destroy", false)
            if !destroy && !intent.GetBooleanExtra("goo.native_menu_relaunched", false) {
                intent.PutExtra("goo.native_menu_relaunched", true)
                Recreate()
            } else {
                if !destroy { Log.Info("GooNativeMenus", "passed activity-relaunch") }
                GooView.PostDelayed(() -> RunMenuTest(0), 100)
            }
        }
    }

    protected override func OnDestroy() {
        base.OnDestroy()
        if Intent?.GetBooleanExtra("goo.native_menu_destroy", false) == true {
            Log.Info("GooNativeMenus", "activity-destroyed")
        }
    }

    private func RunInputTest(attempt int32) {
        if IsFinishing || IsDestroyed {
            return
        }
        if AndroidInputChecks.TryRun(GooView) {
            return
        }
        if attempt >= 100 {
            throw InvalidOperationException("Android input test did not receive a mounted editor.")
        }
        GooView.PostDelayed(() -> RunInputTest(attempt + 1), 100)
    }

    private func RunMenuTest(attempt int32) {
        if IsFinishing || IsDestroyed {
            return
        }
        if AndroidNativeMenuChecks.TryRun(
            GooView,
            if Intent?.GetBooleanExtra("goo.native_menu_destroy", false) == true {
                this
            } else {
                default(MainActivity?)
            }
        ) {
            return
        }
        if attempt >= 100 {
            throw InvalidOperationException("Android native menu owner did not attach.")
        }
        GooView.PostDelayed(() -> RunMenuTest(attempt + 1), 100)
    }

    private func RunPopupTest(attempt int32) {
        if IsFinishing || IsDestroyed {
            return
        }
        if AndroidPopupChecks.TryRun(GooView) {
            return
        }
        if attempt >= 100 {
            throw InvalidOperationException("Android popup test did not receive a presentation surface.")
        }
        GooView.PostDelayed(() -> RunPopupTest(attempt + 1), 100)
    }
}
