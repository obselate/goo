package GooPackageSmoke

import Goo
import System
import System.Diagnostics
import System.Diagnostics.CodeAnalysis
import System.Reflection
import System.Runtime.InteropServices
import System.Threading
import System.Threading.Tasks
import Tmds.DBus.Protocol

internal sealed class TrayLinuxSmoke : IPathMethodHandler, IDisposable {
    private const ItemPath string = "/StatusNotifierItem"
    private const MenuPath string = ItemPath + "/Menu"
    private const ItemInterface string = "org.kde.StatusNotifierItem"
    private const MenuInterface string = "com.canonical.dbusmenu"
    private let connection DBusConnection = DBusConnection(DBusAddress.Session!!)
    private var service string = ""
    private var menuId int32
    internal let Registered TaskCompletionSource[string] = TaskCompletionSource[string](TaskCreationOptions.RunContinuationsAsynchronously)
    public prop Path string { get -> "/StatusNotifierWatcher" }
    public prop HandlesChildPaths bool { get -> false }

    internal init() {
        connection.ConnectAsync().AsTask().GetAwaiter().GetResult()
        connection.AddMethodHandler(this)
        Check(connection.TryRequestNameAsync("org.kde.StatusNotifierWatcher", RequestNameOptions.None)
            .GetAwaiter().GetResult(), "Own private SNI watcher")
    }

    public func HandleMethodAsync(context MethodContext) ValueTask {
        let request = context.Request
        if request.InterfaceAsString == "org.kde.StatusNotifierWatcher" && request.MemberAsString == "RegisterStatusNotifierItem" {
            let reader = request.GetBodyReader()
            service = reader.ReadString()
            using let writer = context.CreateReplyWriter("")
            context.Reply(writer.CreateMessage())
            Registered.TrySetResult(service)
        } else if request.InterfaceAsString == "org.freedesktop.DBus.Properties" && request.MemberAsString == "Get" {
            using let writer = context.CreateReplyWriter("v")
            writer.WriteVariantBool(true)
            context.Reply(writer.CreateMessage())
        } else { context.ReplyUnknownMethodError() }
        return ValueTask.CompletedTask
    }

    internal async func VerifyAsync(title string, activate bool) Task {
        let actual = await Property("Title")
        Check(actual.GetString() == title, "SNI title update")
        let menu = await Property("Menu")
        Check(menu.GetObjectPathAsString() == MenuPath, "SNI DBusMenu path")
        let pixels = await Property("IconPixmap")
        Check(pixels.Count == 1 && pixels.GetItem(0).GetItem(0).GetInt32() == 2 &&
            pixels.GetItem(0).GetItem(2).GetArray[uint8]()[0] == 255, "SNI ARGB pixmap")
        let layout = await Layout()
        Check(layout.GetItem(1).GetDictionary[string, VariantValue]()["label"].GetString() == "Open " + title, "DBusMenu updated label")
        Check(layout.GetItem(1).GetDictionary[string, VariantValue]()["toggle-state"].GetInt32() == 1, "DBusMenu checked state")
        let id = layout.GetItem(0).GetInt32()
        Check(menuId == 0 || menuId == id, "DBusMenu stable ID across update")
        menuId = id
        await Click(id)
        if activate { await Activate() }
        Console.WriteLine("Private SNI watcher and DBusMenu passed: $title, ID $id.")
    }

    internal func VerifyDisposedAsync() Task {
        using let writer = connection.GetMessageWriter()
        writer.WriteMethodCallHeader("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "NameHasOwner", "s")
        writer.WriteString(service)
        return connection.CallMethodAsync(writer.CreateMessage(), (message Message, _ object?) -> {
            let reader = message.GetBodyReader()
            Check(!reader.ReadBool(), "SNI service removed on dispose")
            return true
        })
    }

    private func Property(name string) Task[VariantValue] {
        using let writer = connection.GetMessageWriter()
        writer.WriteMethodCallHeader(service, ItemPath, "org.freedesktop.DBus.Properties", "Get", "ss")
        writer.WriteString(ItemInterface)
        writer.WriteString(name)
        return connection.CallMethodAsync(writer.CreateMessage(), (message Message, _ object?) -> {
            let reader = message.GetBodyReader()
            return reader.ReadVariantValue()
        })
    }

    private func Layout() Task[VariantValue] {
        using let writer = connection.GetMessageWriter()
        writer.WriteMethodCallHeader(service, MenuPath, MenuInterface, "GetLayout", "iias")
        writer.WriteInt32(0)
        writer.WriteInt32(-1)
        writer.WriteArray(System.Array.Empty[string]())
        return connection.CallMethodAsync(writer.CreateMessage(), (message Message, _ object?) -> {
            let reader = message.GetBodyReader()
            Check(reader.ReadUInt32() > 0u, "DBusMenu revision")
            reader.AlignStruct()
            Check(reader.ReadInt32() == 0, "DBusMenu root")
            reader.ReadDictionaryOfStringToVariantValue()
            let children = reader.ReadArrayOfVariantValue()
            Check(children.Length == 2, "DBusMenu children")
            Check(!children[1].GetItem(1).GetDictionary[string, VariantValue]()["enabled"].GetBool(), "DBusMenu disabled item")
            return children[0]
        })
    }

    private func Click(id int32) Task {
        using let writer = connection.GetMessageWriter()
        writer.WriteMethodCallHeader(service, MenuPath, MenuInterface, "Event", "isvu")
        writer.WriteInt32(id)
        writer.WriteString("clicked")
        writer.WriteVariantInt32(0)
        writer.WriteUInt32(0u)
        return connection.CallMethodAsync(writer.CreateMessage())
    }

    private func Activate() Task {
        using let writer = connection.GetMessageWriter()
        writer.WriteMethodCallHeader(service, ItemPath, ItemInterface, "Activate", "ii")
        writer.WriteInt32(0)
        writer.WriteInt32(0)
        return connection.CallMethodAsync(writer.CreateMessage())
    }

    public func Dispose() { connection.Dispose() }
    private func Check(condition bool, message string) {
        if !condition { throw InvalidOperationException(message) }
    }
}

internal shared class TrayMacSmoke {
    internal func Invoke(backend object) {
        let menu = nint(TraySmoke.Field(backend, "menu"))
        if menu == nint(0) || Send(menu, Sel("numberOfItems")) != nint(2) {
            throw InvalidOperationException("Native status menu not installed")
        }
        Arg(menu, Sel("performActionForItemAtIndex:"), nint(0))
    }
    @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "sel_registerName")
    private func Sel(name string) nint;
    @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
    private func Send(value nint, selector nint) nint;
    @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
    private func Arg(value nint, selector nint, argument nint) nint;
}

@UnmanagedFunctionPointer(CallingConvention.Winapi)
internal delegate TraySubclass(window nint, message uint32, wparam nuint, lparam nint, id nuint, data nuint) nint;

internal shared class TrayWindowsSmoke {
    private let callback TraySubclass = Dispatch

    internal async func InvokeAsync(owner Window, backend object, wait Func[Task]) Task {
        let window = nint(TraySmoke.Field(backend, "window"))
        let id = uint32(TraySmoke.Field(backend, "id"))
        let message = RegisterWindowMessageW("Goo.Tray.Callback.1")
        SendMessageW(window, message, nuint(0), nint((id << 16) | 0x400u))
        if SetWindowSubclass(window, callback, nuint(0x4754), nuint(0)) == 0 {
            throw InvalidOperationException("Install menu tracking observer")
        }
        try {
            SendMessageW(window, message, nuint(0), nint((id << 16) | 0x7Bu))
            using let timeout = Timer((_ object?) -> { PostMessageW(window, 0x1Fu, nuint(0), nint(0)) },
                nil, TimeSpan.FromSeconds(10), Timeout.InfiniteTimeSpan)
            await wait()
        } finally { RemoveWindowSubclass(window, callback, nuint(0x4754)) }
    }

    private func Dispatch(window nint, message uint32, wparam nuint, lparam nint, id nuint, data nuint) nint {
        if message == 0x211u {
            PostMessageW(window, 0x100u, nuint(0x28), nint(0))
            PostMessageW(window, 0x100u, nuint(0x0D), nint(0))
        }
        return DefSubclassProc(window, message, wparam, lparam)
    }

    @DllImport("user32.dll", CharSet: CharSet.Unicode)
    private func RegisterWindowMessageW(name string) uint32;
    @DllImport("user32.dll")
    private func SendMessageW(window nint, message uint32, wparam nuint, lparam nint) nint;
    @DllImport("user32.dll")
    private func PostMessageW(window nint, message uint32, wparam nuint, lparam nint) int32;
    @DllImport("comctl32.dll")
    private func SetWindowSubclass(window nint, proc TraySubclass, id nuint, data nuint) int32;
    @DllImport("comctl32.dll")
    private func RemoveWindowSubclass(window nint, proc TraySubclass, id nuint) int32;
    @DllImport("comctl32.dll")
    private func DefSubclassProc(window nint, message uint32, wparam nuint, lparam nint) nint;
}

internal shared class TraySmoke {
    private var owner Window?

    internal func Run() {
        let watcher = if OperatingSystem.IsLinux() { TrayLinuxSmoke() } else { nil }
        try {
            owner = Window{ Title: "Goo tray smoke", Size: LayoutSize(240, 160) }.Open()
            var closing TrayIcon? = nil
            var createdStatus = TrayStatus.Closed
            try {
                RunSmokeWindow(owner!!, async () -> {
                    await NextTickAsync(owner!!)
                    let result = TrayIcon.Create(owner!!, "org.goo.TraySmoke", Options("Initial"))
                    Check(result.Icon != nil, "Create: ${result.Status}: ${result.Error}")
                    createdStatus = result.Status
                    using let icon = result.Icon!!
                    Check(result.Status == TrayStatus.Registered || OperatingSystem.IsWindows() && result.Status == TrayStatus.NoHost,
                        "Native registration: ${result.Status}")
                    var activations = 0
                    var commands = 0
                    let thread = Environment.CurrentManagedThreadId
                    icon.Activated += () -> {
                        Check(Environment.CurrentManagedThreadId == thread, "Activation owner thread")
                        activations++
                    }
                    icon.CommandActivated += (id string) -> {
                        Check(Environment.CurrentManagedThreadId == thread && id == "open", "Command owner thread and stable ID")
                        commands++
                    }
                    let backend = Field(icon, "backend")
                    if watcher != nil {
                        await WaitAsync(watcher.Registered.Task)
                        await WaitAsync(watcher.VerifyAsync("Initial", true))
                    }
                    Check(icon.Update(Options("Updated")) == result.Status, "Native update")
                    if watcher != nil { await WaitAsync(watcher.VerifyAsync("Updated", false)) }
                    else if OperatingSystem.IsMacOS() { TrayMacSmoke.Invoke(backend) }
                    else if OperatingSystem.IsWindows() {
                        await TrayWindowsSmoke.InvokeAsync(owner!!, backend, () -> UntilAsync(() -> commands == 1 && activations == 1))
                    }
                    await UntilAsync(() -> commands == (if watcher != nil { 2 } else { 1 }) && (OperatingSystem.IsMacOS() || activations == 1))
                    icon.Dispose()
                    icon.Dispose()
                    Check(icon.Status == TrayStatus.Closed && icon.Update(Options("Closed")) == TrayStatus.Closed, "Idempotent disposal")
                    if watcher != nil { await WaitAsync(watcher.VerifyDisposedAsync()) }
                    else if OperatingSystem.IsMacOS() { Check(nint(Field(backend, "item")) == nint(0), "Status item released") }
                    else if OperatingSystem.IsWindows() { Check(nint(Field(backend, "image")) == nint(0), "Native icon released") }
                    closing = TrayIcon.Create(owner!!, "org.goo.TraySmoke", Options("Owner close")).Icon!!
                })
                Check(closing!!.Status == TrayStatus.Closed, "Owner closes tray")
                Console.WriteLine("Tray smoke passed: $createdStatus, create, update, menu invocation, dispose, owner close.")
            } finally {
                closing?.Dispose()
                CloseWindow(owner!!)
            }
        } finally {
            watcher?.Dispose()
        }
    }

    private func Options(tooltip string) TrayOptions -> TrayOptions{
        Icons: []ImageSource{ ImageSource(2, 2, []uint8{255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 128}) },
        Tooltip: tooltip,
        Menu: []NativeMenuItem{NativeMenuItem{ Id: "open", Text: "Open " + tooltip, Checked: true },
            NativeMenuItem{ Id: "disabled", Text: "Disabled", Enabled: false }}
    }

    private async func WaitAsync(task Task) Task {
        await UntilAsync(() -> task.IsCompleted)
        task.GetAwaiter().GetResult()
    }

    private async func UntilAsync(ready Func[bool]) Task {
        let clock = Stopwatch.StartNew()
        while !ready() {
            Check(clock.Elapsed < TimeSpan.FromSeconds(15), "Native callback timeout")
            await NextTickAsync(owner!!, 5.0)
        }
    }

    @DynamicDependency(DynamicallyAccessedMemberTypes.NonPublicFields, typeof(TrayIcon))
    @DynamicDependency(DynamicallyAccessedMemberTypes.NonPublicFields, "Goo.MacTrayBackend", "Goo")
    @DynamicDependency(DynamicallyAccessedMemberTypes.NonPublicFields, "Goo.WindowsTrayBackend", "Goo")
    @UnconditionalSuppressMessage("Trimming", "IL2075", Justification: "DynamicDependency preserves Goo tray backend fields for smoke reflection.")
    internal func Field(value object, name string) object -> value.GetType().GetField(name,
        BindingFlags.Instance | BindingFlags.NonPublic)!!.GetValue(value)!!

    private func Check(condition bool, message string) {
        if !condition { throw InvalidOperationException(message) }
    }
}
