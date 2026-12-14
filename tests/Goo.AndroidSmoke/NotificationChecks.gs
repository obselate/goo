package GooAndroidSmokeApp

import Android.App
import Android.Content
import Android.Content.PM
import Android.OS
import Android.Views.Accessibility
import Goo
import Goo.Android
import GooAndroidSmoke
import GooWindow = Goo.Window
import GooApplication = Goo.Application
import GooNotification = Goo.Notification
import System
import System.Threading
import System.Threading.Tasks
import NodeAction = Android.Views.Accessibility.Action
@Activity(Name: "org.goo.androidsmoke.NotificationActivity", Exported: true, LaunchMode: LaunchMode.SingleTop)
sealed class NotificationActivity : GooActivity {
    private var permissionResultCount int32
    internal prop PermissionResultCount int32 -> Volatile.Read(&permissionResultCount)

    public override func OnRequestPermissionsResult(requestCode int32, permissions[]string, grantResults[]Permission) {
        base.OnRequestPermissionsResult(requestCode, permissions, grantResults)
        Interlocked.Increment(&permissionResultCount)
    }

    protected override func CreateWindow() Goo.Window {
        GooApplication.Activated += OnActivation
        return SmokeApplication.CreateWindow()
    }

    shared {
        private var lastNotification ApplicationActivation?
        internal prop LastNotification ApplicationActivation? {
            get -> Volatile.Read(&lastNotification)
            set -> Volatile.Write(&lastNotification, value)
        }
        private func OnActivation(activation ApplicationActivation) {
            if activation.Kind != ApplicationActivationKind.Notification { return }
            LastNotification = activation
            Android.Util.Log.Info("GooNotifications", "id=${activation.NotificationId} payload=${activation.Payload} initial=${activation.IsInitial} action=${activation.ActionId}")
        }

    }

    protected override func OnDestroy() {
        GooApplication.Activated -= OnActivation
        base.OnDestroy()
    }
}
@Instrumentation(Name: "org.goo.androidsmoke.NotificationChecks", TargetPackage: "org.goo.androidsmoke", FunctionalTest: true)
sealed class NotificationChecks : Instrumentation {
    private var activity NotificationActivity?
    private var automation UiAutomation?
    public init() {}
    public init(handle nint, ownership Android.Runtime.JniHandleOwnership) : base(handle, ownership) {}

    override func OnCreate(arguments Bundle?) {
        base.OnCreate(arguments)
        Start()
    }

    override func OnStart() {
        using let result = Bundle()
        var status = Result.Ok
        try {
            automation = UiAutomation ?? throw InvalidOperationException("UiAutomation is unavailable.")
            using let info = automation!!.ServiceInfo!!
            info.Flags |= Android.AccessibilityServices.AccessibilityServiceFlags.ReportViewIds
                | Android.AccessibilityServices.AccessibilityServiceFlags.RetrieveInteractiveWindows
            automation!!.ServiceInfo = info
            using let intent = Intent(TargetContext!!, typeof(NotificationActivity))
            intent.AddFlags(ActivityFlags.NewTask | ActivityFlags.ClearTask)
            activity = NotificationActivity(StartActivitySync(intent)!!)
            RunOnMainSync(() -> {
                GooApplication.ConfigureNotifications(Options("smoke"))
            })
            CheckPermission()
            CheckDelivery()
            CheckDisabledChannel()
            CheckActivityRecreation()
            Require(Call(() -> GooApplication.ShowNotificationAsync(Message("cold", "Goo cold activation", "cold-payload"))),
                "Cold activation notification was not accepted.")
            result.PutString("stream", "GOO_NOTIFICATIONS_PASS\n")
        } catch (error Exception) {
            result.PutString("stream", "GOO_NOTIFICATIONS_FAIL\n" + error.ToString() + "\n")
            status = Result.Canceled
        }
        Finish(status, result)
    }

    private func CheckPermission() {
        Require(!Call(() -> GooApplication.ShowNotificationAsync(Message("blocked", "Blocked", ""))), "Show requested or bypassed permission.")
        var pending Task[bool]? = nil
        RunOnMainSync(() -> { pending = GooApplication.RequestNotificationPermissionAsync() })
        Require(!Call(() -> GooApplication.RequestNotificationPermissionAsync()), "A second permission request was accepted.")
        Wait(() -> HasPermissionButton("permission_allow_button"), "Permission dialog did not open.")
        DismissPermission()
        Require(!Await(pending!!), "Dismissal changed the permission decision.")
        RunOnMainSync(() -> { pending = GooApplication.RequestNotificationPermissionAsync() })
        ClickPermission("permission_deny_button")
        Require(!Await(pending!!), "Denial reported granted.")
        Require(!Call(() -> GooApplication.ShowNotificationAsync(Message("blocked", "Blocked", ""))), "Show ignored permission denial.")
        RunOnMainSync(() -> { pending = GooApplication.RequestNotificationPermissionAsync() })
        ClickPermission("permission_allow_button")
        Require(Await(pending!!), "Grant did not report granted.")
    }

    private func DismissPermission() {
        let resultCount = activity!!.PermissionResultCount
        Wait(() -> HasPermissionButton("permission_allow_button", requireInputFocus: true), "Permission dialog did not receive input focus.")
        Require(automation!!.PerformGlobalAction(Android.AccessibilityServices.GlobalAction.Back), "Permission dialog back action failed.")
        Wait(() -> activity!!.PermissionResultCount > resultCount && !HasPermissionButton("permission_allow_button"),
            "Permission dismissal did not complete.")
    }

    private func CheckDelivery() {
        Require(Call(() -> GooApplication.ShowNotificationAsync(Message("warm", "Goo warm activation", "old"))), "Submission was not accepted.")
        RunOnMainSync(() -> {
            GooApplication.ConfigureNotifications(Options("replacement"))
            Require(GooApplication.ShowNotificationAsync(Message("warm", "Goo warm activation", "new-😀")).Result, "Cross-channel replacement failed.")
            GooApplication.ConfigureNotifications(Options("smoke"))
        })
        let manager = NotificationManager(activity!!.GetSystemService(Context.NotificationService)!!)
        Wait(() -> HasActiveNotification(manager, "warm"), "Accepted notification was not in the center.")
        let active = manager.GetActiveNotifications()!!
        try {
            Require(active.Length == 1, "Replacement created a second notification.")
            NotificationActivity.LastNotification = nil
            RunOnMainSync(() -> { active[0].Notification!!.ContentIntent!!.Send() })
            Wait(() -> NotificationActivity.LastNotification?.NotificationId == "warm", "Warm tap did not activate Goo.")
            let activation = NotificationActivity.LastNotification!!
            Require(!activation.IsInitial && activation.Payload == "new-😀" && activation.ActionId == "", "Warm activation lost replacement data or initial state.")
        } finally { for entry in active { entry.Dispose() } }
        Require(Call(() -> GooApplication.RemoveNotificationAsync("warm")), "Removal was not accepted.")
        Wait(() -> !HasActiveNotification(manager, "warm"), "Removal left an active entry.")
    }

    private func HasActiveNotification(manager NotificationManager, tag string) bool {
        let active = manager.GetActiveNotifications()!!
        try {
            for entry in active {
                if entry.Tag == tag && entry.Id == 0 { return true }
            }
            return false
        } finally {
            for entry in active { entry.Dispose() }
        }
    }

    private func CheckDisabledChannel() {
        RunOnMainSync(() -> {
            let manager = NotificationManager(activity!!.GetSystemService(Context.NotificationService)!!)
            using let channel = NotificationChannel("disabled", "Disabled smoke", NotificationImportance.None)
            manager.CreateNotificationChannel(channel)
            GooApplication.ConfigureNotifications(Options("disabled"))
            Require(!GooApplication.ShowNotificationAsync(Message("disabled", "Disabled", "")).Result, "Show ignored the disabled channel.")
            GooApplication.ConfigureNotifications(Options("smoke"))
        })
    }

    private func CheckActivityRecreation() {
        let monitor = AddMonitor("org.goo.androidsmoke.NotificationActivity", nil, false)!!
        try {
            RunOnMainSync(activity!!.Recreate)
            Wait(() -> {
                let replacement = monitor.LastActivity as NotificationActivity
                if replacement == nil || replacement.Equals(activity) { return false }
                activity = replacement
                return true
            }, "The activity did not recreate.")
            RunOnMainSync(() -> {
                GooApplication.ConfigureNotifications(Options("smoke"))
            })
        } finally {
            RemoveMonitor(monitor)
            monitor.Dispose()
        }
    }

    private func Options(channel string) NotificationOptions -> NotificationOptions{
        ChannelId: channel, ChannelName: "Goo notification smoke", SmallIconResource: "goo_notification"
    }

    private func Message(id string, title string, payload string) GooNotification -> GooNotification{
        Id: id, Title: title, Body: "Android NotificationManager smoke", Payload: payload
    }

    private func Call(operation Func[Task[bool]]) bool {
        var task Task[bool]? = nil
        RunOnMainSync(() -> { task = operation() })
        return Await(task!!)
    }

    private func Await(task Task[bool]) bool {
        Require(task.Wait(TimeSpan.FromSeconds(10)), "Notification operation did not complete.")
        return task.GetAwaiter().GetResult()
    }

    private func HasPermissionButton(id string, requireInputFocus bool = false) bool {
        using let root = automation!!.RootInActiveWindow
        using let button = if root == nil { nil } else { FindButton(root, id) }
        if !requireInputFocus { return button != nil }
        using let window = button?.Window
        return window?.IsFocused == true
    }

    private func ClickPermission(id string) {
        Wait(() -> {
            using let root = automation!!.RootInActiveWindow
            using let button = if root == nil { nil } else { FindButton(root, id) }
            return button != nil && button.PerformAction(NodeAction.Click)
        }, "Permission button click failed: " + id)
        Wait(() -> !HasPermissionButton(id), "Permission dialog did not close.")
    }

    private func FindButton(node AccessibilityNodeInfo, id string) AccessibilityNodeInfo? {
        if node.ViewIdResourceName?.EndsWith(":id/" + id, StringComparison.Ordinal) == true { return AccessibilityNodeInfo(node) }
        var i = 0
        while i < node.ChildCount {
            using let child = node.GetChild(i)
            if child != nil { if let found = FindButton(child, id) { return found } }
            i++
        }
        return nil
    }

    private func Wait(condition Func[bool], error string) {
        let deadline = SystemClock.UptimeMillis() + 10000
        while SystemClock.UptimeMillis() < deadline {
            if condition() { return }
            Thread.Sleep(50)
        }
        throw InvalidOperationException(error)
    }

    private func Require(condition bool, error string) {
        if !condition { throw InvalidOperationException(error) }
    }
}
