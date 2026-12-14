package GooPackageSmoke

import Goo
import Microsoft.Win32
import System
import System.Diagnostics
import System.IO
import System.Linq
import System.Runtime.InteropServices
import System.Runtime.Versioning
import System.Text
import System.Threading
import System.Threading.Tasks

@SupportedOSPlatform("windows")
internal sealed unsafe class WindowsInstalledIdentity : IDisposable {
    private let scheme string
    private let shortcut string

    internal init(identifier string, scheme string) {
        this.scheme = scheme
        shortcut = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), scheme + ".lnk")
        let initialized = CoInitializeEx(nint(0), 0u)
        if initialized < 0 && initialized != -2147417850 { Marshal.ThrowExceptionForHR(initialized) }
        try {
            {
                using let protocol = Registry.CurrentUser.CreateSubKey("Software\\Classes\\" + scheme)
                protocol.SetValue("URL Protocol", "")
                using let command = protocol.CreateSubKey("shell\\open\\command")
                command.SetValue("", "\"${Environment.ProcessPath}\" --goo-notification \"%1\"")
            }
            var clsid = Guid("00021401-0000-0000-c000-000000000046")
            var iid = Guid("000214f9-0000-0000-c000-000000000046")
            Marshal.ThrowExceptionForHR(CoCreateInstance(ref clsid, nint(0), 1u, ref iid, out var link))
            try {
                let setPath = (Method(link, 20) as (unmanaged[Stdcall](nint, nint) -> int32)?)!!
                fixed path *char = Environment.ProcessPath!! {
                    Marshal.ThrowExceptionForHR(setPath(link, nint(path)))
                }
                var storeId = Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99")
                Marshal.ThrowExceptionForHR(Marshal.QueryInterface(link, in storeId, out var store))
                try {
                    fixed text *char = identifier { SetProperty(store, 5u, uint16(31), nint(text)) }
                    var activator = Guid.NewGuid()
                    SetProperty(store, 26u, uint16(72), nint(&activator))
                    let commit = (Method(store, 7) as (unmanaged[Stdcall](nint) -> int32)?)!!
                    Marshal.ThrowExceptionForHR(commit(store))
                } finally { Marshal.Release(store) }
                var persistId = Guid("0000010b-0000-0000-c000-000000000046")
                Marshal.ThrowExceptionForHR(Marshal.QueryInterface(link, in persistId, out var persist))
                try {
                    let save = (Method(persist, 6) as (unmanaged[Stdcall](nint, nint, int32) -> int32)?)!!
                    fixed path *char = shortcut { Marshal.ThrowExceptionForHR(save(persist, nint(path), 1)) }
                } finally { Marshal.Release(persist) }
            } finally { Marshal.Release(link) }
        } catch (error Exception) {
            Dispose()
            throw error
        } finally { if initialized >= 0 { CoUninitialize() } }
    }

    public func Dispose() {
        File.Delete(shortcut)
        Registry.CurrentUser.DeleteSubKeyTree("Software\\Classes\\" + scheme, false)
    }

    @StructLayout(LayoutKind.Sequential)
    private struct PropertyKey {
        internal var Format Guid
        internal var Id uint32
    }

    @StructLayout(LayoutKind.Explicit, Size: 24)
    private struct PropertyValue {
        @FieldOffset(0) internal var Kind uint16
        @FieldOffset(8) internal var Data nint
    }

    shared {
        private func SetProperty(store nint, id uint32, kind uint16, data nint) {
            var key = PropertyKey{ Format: Guid("9f4c2855-9f79-4b39-a8d0-e1d42de1d5f3"), Id: id }
            var value = PropertyValue{ Kind: kind, Data: data }
            let set = (Method(store, 6) as (unmanaged[Stdcall](nint, nint, nint) -> int32)?)!!
            Marshal.ThrowExceptionForHR(set(store, nint(&key), nint(&value)))
        }

        private func Method(value nint, slot int32) nint -> Marshal.ReadIntPtr(Marshal.ReadIntPtr(value), slot * IntPtr.Size)

        @DllImport("ole32.dll")
        private func CoInitializeEx(reserved nint, kind uint32) int32;
        @DllImport("ole32.dll")
        private func CoUninitialize();
        @DllImport("ole32.dll")
        private func CoCreateInstance(ref clsid Guid, outer nint, context uint32, ref iid Guid, out result nint) int32;
    }
}

internal shared class NotificationsSmoke {
    private const Identity string = "org.goo.notifications.smoke"
    private const Id string = "notification-42"
    private const Payload string = "opaque|report-42|α"

    internal func Run(arguments []string) {
        Application.Configure("Goo notification smoke", "1.0", Identity)
        let instance = Application.AcquireSingleInstance([]string{})
        Require(instance != nil, "Activation initialization failed")
        using let lease = instance!!
        Application.ConfigureNotifications(NotificationOptions{})
        if arguments.Length > 0 && arguments[0] == "missing" {
            Require(!Application.ShowNotificationAsync(Notification{ Id: Id, Title: "Probe" }).GetAwaiter().GetResult(),
                "An unbundled macOS process claimed identity")
            Console.WriteLine("notifications: missing bundle identity returned false")
            return
        }
        Require(Application.CanShowNotifications, "Notification support unavailable")
        let window = Window{ Size: LayoutSize(160, 100), InitiallyVisible: false, Root: EmptySmokeCell() }.Open()
        let owner = Environment.CurrentManagedThreadId
        var received = false
        let callback Action[ApplicationActivation] = activation -> {
            if activation.Kind != ApplicationActivationKind.Notification { return }
            Require(Environment.CurrentManagedThreadId == owner, "Notification activation left the UI thread")
            Require(activation.NotificationId == Id && activation.ActionId == "" && activation.Payload == Payload,
                "Native notification activation changed identity or payload")
            Require(!activation.IsInitial, "A warm notification became a cold activation")
            received = true
        }
        Application.Activated += callback
        try {
            RunSmokeWindow(window, async () -> {
                let permission = await CompleteAsync(Application.RequestNotificationPermissionAsync(), window)
                let message = Notification{
                    Id: Id, Title: "Native notification proof", Body: "plain <&> text", Payload: Payload,
                }
                if OperatingSystem.IsLinux() {
                    Require(permission, "Linux permission check failed")
                    Require(await CompleteAsync(Application.ShowNotificationAsync(Notification{ Id: Id, Title: "Old notification", Payload: "old" }), window),
                        "Initial native notification was not accepted")
                    Require(await CompleteAsync(Application.ShowNotificationAsync(message), window),
                        "Native notification replacement was not accepted")
                    let root = Path.GetFullPath(arguments[1])
                    Directory.CreateDirectory(root)
                    File.WriteAllText(Path.Combine(root, "ready"), "ready")
                    let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 30
                    while !received && Stopwatch.GetTimestamp() < deadline {
                        await NextTickAsync(window, 10.0)
                    }
                    Require(received, "The native daemon action did not reach Application.Activated")
                    Require(await CompleteAsync(Application.ShowNotificationAsync(message), window),
                        "Native notification could not be resubmitted after activation")
                } else {
                    let shown = await CompleteAsync(Application.ShowNotificationAsync(message), window)
                    Console.WriteLine("notifications: permission=$permission, submission=$shown")
                }
                Require(await CompleteAsync(Application.RemoveNotificationAsync(Id), window),
                    "Native removal was not accepted")
                Console.WriteLine("notifications: native permission, submission, and removal checks passed")
            }, 60000.0)
        } finally {
            Application.Activated -= callback
            CloseWindow(window)
        }
    }

    internal func RunWindows(args []string) {
        RunWindowsAsync(args).GetAwaiter().GetResult()
    }

    private func Output(scheme string) string -> Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        scheme + ".payload"
    )

    private async func RunWindowsAsync(args []string) Task {
        if !OperatingSystem.IsWindows() { throw PlatformNotSupportedException() }
        if args.Length == 2 && args[0] == "--goo-notification" {
            var received ApplicationActivation? = nil
            let callback Action[ApplicationActivation] = value -> { received = value }
            Application.Activated += callback
            Application.Configure("Notifications activation smoke", "1.0", "org.goo.notifications.activation." + Guid.NewGuid().ToString("N"))
            let instance = Application.AcquireSingleInstance(args)
            Require(instance != nil, "Activation initialization failed")
            using let lease = instance!!
            let window = Window{ Size: LayoutSize(64, 64), InitiallyVisible: false, Root: EmptySmokeCell() }.Open()
            try {
                RunSmokeWindow(window, async () -> {
                    let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10
                    while received == nil && Stopwatch.GetTimestamp() < deadline {
                        await NextTickAsync(window, 10.0)
                    }
                }, 15000.0)
            } finally {
                Application.Activated -= callback
                CloseWindow(window)
            }
            Require(received?.Kind == ApplicationActivationKind.Notification, "Protocol did not raise notification activation")
            let activationOutput = Output(Uri(args[1]).Scheme)
            let activation = received!!
            File.WriteAllLines(activationOutput + ".new", []string{activation.NotificationId, activation.ActionId, activation.Payload}
                .Select(value -> Convert.ToBase64String(Encoding.UTF8.GetBytes(value))))
            File.Move(activationOutput + ".new", activationOutput)
            return
        }

        let scheme = "goo-toast-smoke-" + Guid.NewGuid().ToString("N")
        let identifier = "org.goo.notifications." + Guid.NewGuid().ToString("N")
        Application.Configure("Notifications smoke", "1.0", identifier)
        let options = NotificationOptions{ ActivationScheme: scheme }
        Application.ConfigureNotifications(options)
        let message = Notification{
            Id: "notice λ & \"quoted\"", Title: "Goo <notification> & protocol", Body: "Headless acceptance check",
            Payload: "opaque λ😀 & ? = # % + \"quoted\" \\ path\nsecond line",
        }
        Require(!await Application.ShowNotificationAsync(message), "Missing installation was accepted")
        using let identity = WindowsInstalledIdentity(identifier, scheme)
        Application.ConfigureNotifications(options)
        let permission = await Application.RequestNotificationPermissionAsync()
        Console.WriteLine("permission: $permission")
        let shown = await Application.ShowNotificationAsync(message)
        Console.WriteLine("show: $shown")
        if shown {
            let removed = await Application.RemoveNotificationAsync(message.Id)
            Require(removed, "Remove failed")
        }

        let launch = scheme + "://goo-notification/activate?id=" + Uri.EscapeDataString(message.Id)
            + "&action=&data=" + Uri.EscapeDataString(message.Payload)
        let output = Output(scheme)
        try {
            using let process = Process.Start(ProcessStartInfo{ FileName: launch, UseShellExecute: true })
            let watch = Stopwatch.StartNew()
            while !File.Exists(output) && watch.Elapsed < TimeSpan.FromSeconds(20) { await Task.Delay(50) }
            Require(File.Exists(output), "Registered protocol did not reach its handler")
            let received = File.ReadAllLines(output).Select(value -> Encoding.UTF8.GetString(Convert.FromBase64String(value)))
            Require(received.SequenceEqual([]string{message.Id, "", message.Payload}), "Protocol activation changed notification data")
            Console.WriteLine("protocol: notification event retained ID, empty action and opaque Unicode payload")
        } finally {
            if File.Exists(output) { File.Delete(output) }
        }
    }

    private async func CompleteAsync[T any](task Task[T], window Window) Task[T] {
        let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 30
        while !task.IsCompleted && Stopwatch.GetTimestamp() < deadline {
            await NextTickAsync(window, 10.0)
        }
        Require(task.IsCompleted, "Native notification completion timed out")
        return task.GetAwaiter().GetResult()
    }

    private func Require(value bool, message string) {
        if !value { throw InvalidOperationException(message) }
    }
}
