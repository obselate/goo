package GooPackageSmoke

import Goo
import System
import System.Diagnostics
import System.IO
import System.Runtime.InteropServices
import System.Text
import System.Threading.Tasks
import Tmds.DBus.Protocol

internal class LinuxFileDialogSmoke : IPathMethodHandler, IDisposable {
    private let connection DBusConnection = DBusConnection(DBusAddress.Session!!)
    private var received int32
    private var errorName string = ""
    public prop Path string { get -> "/org/freedesktop/portal/desktop" }
    public prop HandlesChildPaths bool { get -> true }

    public init() {
        connection.ConnectAsync().AsTask().GetAwaiter().GetResult()
        connection.AddMethodHandler(this)
        if !connection.TryRequestNameAsync("org.freedesktop.portal.Desktop", RequestNameOptions.None).GetAwaiter().GetResult() {
            throw InvalidOperationException("The private portal name is occupied")
        }
    }

    public func HandleMethodAsync(context MethodContext) ValueTask {
        let request = context.Request
        if request.InterfaceAsString == "org.freedesktop.DBus.Introspectable" {
            using let writer = context.CreateReplyWriter("s")
            writer.WriteString("<node><interface name='org.freedesktop.portal.FileChooser'/></node>")
            context.Reply(writer.CreateMessage())
        } else if request.InterfaceAsString == "org.freedesktop.portal.FileChooser" {
            if errorName != "" {
                context.ReplyError(errorName, "Portal regression error")
                return ValueTask.CompletedTask
            }
            let reader = request.GetBodyReader()
            reader.ReadString()
            reader.ReadString()
            let options = reader.ReadDictionaryOfStringToVariantValue()
            if request.MemberAsString == "OpenFile" {
                let folder = Encoding.UTF8.GetString(options["current_folder"].GetArray[uint8]()).TrimEnd(char(0))
                if !Directory.Exists(folder) { throw InvalidOperationException("current_folder is not a directory: " + folder) }
            }
            if request.MemberAsString == "SaveFile" {
                if options["current_name"].GetString() != "goo-dialog-regression.txt" {
                    throw InvalidOperationException("SaveFile lost current_name")
                }
                let file = Encoding.UTF8.GetString(options["current_file"].GetArray[uint8]()).TrimEnd(char(0))
                if !File.Exists(file) { throw InvalidOperationException("SaveFile lost current_file") }
            }
            received++
            context.ReplyError("org.freedesktop.portal.Error.Cancelled", "Regression probe completed")
        } else { context.ReplyUnknownMethodError() }
        return ValueTask.CompletedTask
    }

    public async func RunAsync(window Window) Task {
        let file = System.IO.Path.Combine(Environment.CurrentDirectory, "goo-dialog-regression.txt")
        File.WriteAllText(file, "regression")
        try {
            for kind in []FileDialogKind{FileDialogKind.OpenFile, FileDialogKind.SaveFile} {
                let pending = window.ShowFileDialogAsync(kind, FileDialogOptions{InitialPath: file})
                let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10
                while !pending.IsCompleted && Stopwatch.GetTimestamp() < deadline { await NextTickAsync(window, 10.0) }
                if !pending.IsCompleted { throw TimeoutException("Portal chooser did not complete") }
                pending.GetAwaiter().GetResult()
            }
            if received != 2 { throw InvalidOperationException("Both chooser methods must reach the portal") }
            Console.WriteLine("PASS portal OpenFile folder and SaveFile current_file/current_name")
            for name in []string{"UnknownMethod", "UnknownInterface", "NotSupported", "ServiceUnknown", "NameHasNoOwner", "Failed"} {
                errorName = "org.freedesktop.DBus.Error." + name
                let pending = window.ShowFileDialogAsync(FileDialogKind.OpenFile)
                let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10
                while !pending.IsCompleted && Stopwatch.GetTimestamp() < deadline { await NextTickAsync(window, 10.0) }
                if !pending.IsCompleted { throw TimeoutException("Portal error did not complete") }
                let result = pending.GetAwaiter().GetResult()
                let expected = if name == "Failed" { FileDialogStatus.Failed } else { FileDialogStatus.Unsupported }
                if result.Status != expected { throw InvalidOperationException("$name returned ${result.Status}, expected $expected") }
            }
            Console.WriteLine("PASS portal capability errors return Unsupported and execution errors remain Failed")
        } finally { File.Delete(file) }
    }

    public func Dispose() { connection.Dispose() }
}

@UnmanagedFunctionPointer(CallingConvention.Winapi)
internal delegate NativeMenuWindowsSubclass(
    window nint,
    message uint32,
    wparam nuint,
    lparam nint,
    id nuint,
    data nuint
) nint;

internal unsafe shared class NativeMenuWindowsSmoke {
    private let callback NativeMenuWindowsSubclass = Dispatch
    private var $select bool
    private var current nint

    internal async func RunAsync(
        first Window,
        second Window,
        firstBar NativeMenuBar,
        secondBar NativeMenuBar,
        firstItems[]NativeMenuItem,
        secondItems[]NativeMenuItem,
        firstCount() -> int32,
        secondCount() -> int32
    ) Task {
        Check(firstBar.SetItems(firstItems).Status == NativeMenuStatus.Success, "Install Windows first bar")
        Check(secondBar.SetItems(secondItems).Status == NativeMenuStatus.Success, "Install Windows second bar")
        let firstHandle = FindWindowW(0, first.Title)
        let secondHandle = FindWindowW(0, second.Title)
        Check(GetMenu(firstHandle) != 0 && GetMenu(secondHandle) != 0, "Per-window native menu bars")
        SendMessageW(firstHandle, 0x111, 1, 0)
        Check(firstCount() == 0, "Activation is posted, not called on native stack")
        await NextTickAsync(first)
        Check(firstCount() == 1 && secondCount() == 0, "WM_COMMAND routes once")
        SendMessageW(firstHandle, 0x211, 0, 0)
        SendMessageW(firstHandle, 0x111, 1, 0)
        SendMessageW(firstHandle, 0x212, 0, 0)
        Check(firstCount() == 1, "Tracking completion waits for native dispatch")
        await NextTickAsync(first)
        Check(firstCount() == 2, "Tracking releases input before activation")
        await KeyAsync(first, firstHandle)
        Check(firstCount() == 3 && secondCount() == 0, "First native accelerator routes once")
        await KeyAsync(second, secondHandle)
        Check(firstCount() == 3 && secondCount() == 1, "Second native accelerator routes once")
        Console.WriteLine("Windows menu accelerators passed.")
        SendMessageW(secondHandle, 0x51, 0, GetKeyboardLayout(0))
        await KeyAsync(second, secondHandle)
        Check(secondCount() == 2, "Accelerator rebuild after keyboard layout notification")
        current = secondHandle
        Check(SetWindowSubclass(current, callback, 0x474E, 0) != 0, "Coexisting native subclass")
        try {
            $select = true
            let selected = NativeMenus.ShowContextMenuAsync(
                second,
                Point{X: 10.0, Y: 10.0},
                []NativeMenuItem{
                    NativeMenuItem{Id: "other", Text: "Other"},
                    NativeMenuItem{
                        Id: "context",
                        Text: "Context",
                        Shortcut: NativeMenuShortcut{Key: "x", Modifiers: KeyModifiers.Ctrl}
                    }
                }
            )
            Check(!selected.IsCompleted, "Native context launch is queued")
            Check(
                NativeMenus.ShowContextMenuAsync(second, Point(), firstItems).Result.Status == NativeMenuStatus.Busy,
                "Concurrent native context menu is Busy"
            )
            let selectedResult = await selected
            Check(
                selectedResult.Status == NativeMenuStatus.Success && selectedResult.ItemId == "context",
                "Native context accelerator returns selection"
            )
            Check(secondCount() == 2, "Context selection does not activate the bar")
            Console.WriteLine("Windows native context selection passed.")
            $select = false
            let cancelled = NativeMenus.ShowContextMenuAsync(second, Point(), firstItems)
            let cancelledResult = await cancelled
            Check(
                cancelledResult.Status == NativeMenuStatus.Cancelled && cancelledResult.ItemId == "",
                "Native context cancellation is explicit"
            )
        } finally {
            RemoveWindowSubclass(current, callback, 0x474E)
        }
        SendMessageW(firstHandle, 0x211, 0, 0)
        SendMessageW(firstHandle, 0x111, 1, 0)
        first.RequestClose()
        SendMessageW(firstHandle, 0x212, 0, 0)
        await NextTickAsync(second)
        Check(!first.IsOpen && firstCount() == 3, "Owner close completes before queued tracking action")
        secondBar.Dispose()
        firstBar.Dispose()
        Check(GetMenu(firstHandle) == 0 && GetMenu(secondHandle) == 0, "Owned bars detach and free handles")
    }

    private async func KeyAsync(owner Window, window nint) Task {
        let saved = [256]uint8
        let keys = [256]uint8
        GetKeyboardState(saved)
        keys[0x11] = uint8(0x80)
        keys[0x58] = uint8(0x80)
        try {
            SetKeyboardState(keys)
            PostMessageW(window, 0x100, 0x58, 0)
            await NextTickAsync(owner)
        } finally {
            SetKeyboardState(saved)
        }
    }

    private func Dispatch(window nint, message uint32, wparam nuint, lparam nint, id nuint, data nuint) nint {
        if message == uint32(0x211) {
            Console.WriteLine("Windows native context tracking entered.")
            if $select {
                SendMessageW(window, 0x111, 1, 0)
                let keys = [256]uint8
                GetKeyboardState(keys)
                keys[0x11] = uint8(0x80)
                SetKeyboardState(keys)
                PostMessageW(window, 0x100, 0x58, 0)
            } else {
                PostMessageW(window, 0x1F, 0, 0)
            }
        }
        return DefSubclassProc(window, message, wparam, lparam)
    }

    private func Check(condition bool, message string) {
        if !condition { throw InvalidOperationException(message) }
    }

    @DllImport("user32.dll", CharSet = CharSet.Unicode)
    private func FindWindowW(name nint, title string) nint;
    @DllImport("user32.dll")
    private func GetMenu(window nint) nint;
    @DllImport("user32.dll")
    private func SendMessageW(window nint, message uint32, wparam nuint, lparam nint) nint;
    @DllImport("user32.dll")
    private func PostMessageW(window nint, message uint32, wparam nuint, lparam nint) int32;
    @DllImport("user32.dll")
    private func GetKeyboardState(keys[]uint8) int32;
    @DllImport("user32.dll")
    private func SetKeyboardState(keys[]uint8) int32;
    @DllImport("user32.dll")
    private func GetKeyboardLayout(thread uint32) nint;
    @DllImport("comctl32.dll")
    private func SetWindowSubclass(window nint, proc NativeMenuWindowsSubclass, id nuint, data nuint) int32;
    @DllImport("comctl32.dll")
    private func RemoveWindowSubclass(window nint, proc NativeMenuWindowsSubclass, id nuint) int32;
    @DllImport("comctl32.dll")
    private func DefSubclassProc(window nint, message uint32, wparam nuint, lparam nint) nint;
}

internal unsafe shared class NativeMenuMac {
    @StructLayout(LayoutKind.Sequential)
    private struct MacPoint {
        var X float64
        var Y float64
    }

    private var observer nint
    var SelectContext bool

    @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint = "objc_getClass")
    func Class(name string) nint;
    @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint = "sel_registerName")
    func Sel(name string) nint;
    @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint = "objc_msgSend")
    func Send(value nint, selector nint) nint;
    @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint = "objc_msgSend")
    private func Arg(value nint, selector nint, arg nint) nint;
    @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint = "objc_msgSend")
    private func Text(value nint, selector nint, text string) nint;
    @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint = "objc_msgSend")
    private func Event(
        value nint, selector nint, type nuint, point MacPoint, flags nuint, timestamp float64,
        number nint, context nint, characters nint, charactersIgnoringModifiers nint, repeat uint8, keyCode uint16
    ) nint;
    @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint = "objc_msgSend")
    private func Schedule(value nint, selector nint, action nint, obj nint, delay float64, modes nint);
    @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint = "objc_msgSend")
    private func Observe(value nint, selector nint, target nint, action nint, name nint, obj nint);
    @DllImport("/usr/lib/libobjc.A.dylib")
    private func objc_allocateClassPair(parent nint, name string, extra nuint) nint;
    @DllImport("/usr/lib/libobjc.A.dylib")
    private func objc_registerClassPair(value nint);
    @DllImport("/usr/lib/libobjc.A.dylib")
    private func class_addMethod(value nint, selector nint, action nint, types string) uint8;

    private func String(text string) nint -> NativeMenuMac.Text(Class("NSString"), Sel("stringWithUTF8String:"), text)

    func KeyWindow(title string) {
        let windows = Send(Send(Class("NSApplication"), Sel("sharedApplication")), Sel("windows"))
        for var i = 0; i < int32(Send(windows, Sel("count"))); i++ {
            let window = Arg(windows, Sel("objectAtIndex:"), i)
            let text = Send(Send(window, Sel("title")), Sel("UTF8String"))
            if Marshal.PtrToStringUTF8(text) == title {
                Arg(window, Sel("makeKeyAndOrderFront:"), 0)
                return
            }
        }
        throw InvalidOperationException("Native owner window not found")
    }

    func Equivalent(key string) {
        let app = Send(Class("NSApplication"), Sel("sharedApplication"))
        let window = Send(app, Sel("keyWindow"))
        if window == 0 {
            throw InvalidOperationException("AppKit did not make the requested window key")
        }
        let e = Event(
            Class("NSEvent"),
            Sel("keyEventWithType:location:modifierFlags:timestamp:windowNumber:context:characters:charactersIgnoringModifiers:isARepeat:keyCode:"),
            10, MacPoint{}, 1u << 20, 0.0, Send(window, Sel("windowNumber")), 0,
            NativeMenuMac.String(key), NativeMenuMac.String(key), 0, 7
        )
        if Arg(Send(app, Sel("mainMenu")), Sel("performKeyEquivalent:"), e) == 0 {
            throw InvalidOperationException("AppKit did not consume the native key equivalent")
        }
    }

    func ObserveTracking() {
        var type = Class("GooNativeMenuSmokeObserver")
        if type == 0 {
            type = objc_allocateClassPair(Class("NSObject"), "GooNativeMenuSmokeObserver", 0)
            class_addMethod(type, Sel("began:"), nint(&Began), "v@:@")
            objc_registerClassPair(type)
        }
        observer = Send(Send(type, Sel("alloc")), Sel("init"))
        Observe(
            Send(Class("NSNotificationCenter"), Sel("defaultCenter")),
            Sel("addObserver:selector:name:object:"),
            observer, Sel("began:"), NativeMenuMac.String("NSMenuDidBeginTrackingNotification"), 0
        )
    }

    func StopObserving() {
        if observer != 0 {
            Arg(Send(Class("NSNotificationCenter"), Sel("defaultCenter")), Sel("removeObserver:"), observer)
            observer = 0
        }
    }

    @UnmanagedCallersOnly
    private func Began(receiver nint, selector nint, notification nint) {
        let menu = Send(notification, Sel("object"))
        if SelectContext { Arg(menu, Sel("performActionForItemAtIndex:"), 0) }
        let modes = Arg(Class("NSArray"), Sel("arrayWithObject:"), NativeMenuMac.String("NSEventTrackingRunLoopMode"))
        Schedule(menu, Sel("performSelector:withObject:afterDelay:inModes:"), Sel("cancelTracking"), 0, 0.0, modes)
    }
}

internal shared class NativeMenuSmoke {
    private func Model(id string)[]NativeMenuItem -> []NativeMenuItem{
        NativeMenuItem{
            Id: id + ".menu",
            Text: "Document",
            Items: []NativeMenuItem{
                NativeMenuItem{
                    Id: id,
                    Text: "Action",
                    Checked: true,
                    Shortcut: NativeMenuShortcut{
                        Key: "X",
                        Modifiers: if OperatingSystem.IsMacOS() { KeyModifiers.Super } else if OperatingSystem.IsWindows() { KeyModifiers.Ctrl } else { KeyModifiers.None }
                    }
                },
                NativeMenuItem{Id: id + ".disabled", Text: "Disabled", Enabled: false}
            }
        }
    }

    private func Check(condition bool, message string) {
        if !condition { throw InvalidOperationException(message) }
    }

    internal func Run() {
        let portal = if OperatingSystem.IsLinux() && Environment.GetEnvironmentVariable("GOO_HEADLESS_PRIVATE_BUS") == "1" {
            LinuxFileDialogSmoke()
        } else { nil }
        try {
            let first = Window{Title: "Native menu first", Size: LayoutSize(240, 160)}.Open()
            let second = Window{Title: "Native menu second", Size: LayoutSize(240, 160)}.Open()
            try {
                RunSmokeWindow(second, async () -> {
                    await NextTickAsync(second)
                    if let p = portal { await p.RunAsync(first) }
                    using let firstBar = NativeMenuBar(first)
                    using let secondBar = NativeMenuBar(second)
                    var firstCount = 0
                    var secondCount = 0
                    firstBar.Activated += (id string) -> {
                        Check(id == "first", "First activation ID")
                        firstCount++
                    }
                    secondBar.Activated += (id string) -> {
                        Check(id == "second", "Second activation ID")
                        secondCount++
                    }
                    let firstItems = Model("first")
                    let secondItems = Model("second")
                    try {
                        firstBar.SetItems([]NativeMenuItem{NativeMenuItem{Id: "duplicate"}, NativeMenuItem{Id: "duplicate"}})
                        throw InvalidOperationException("Duplicate identifiers accepted")
                    } catch (ArgumentException) { }
                    if OperatingSystem.IsWindows() || OperatingSystem.IsMacOS() {
                        let child = Window{Owner: second, Title: "Native menu child", Size: LayoutSize(160, 120)}.Open()
                        let pending = NativeMenus.ShowContextMenuAsync(child, Point(), firstItems)
                        let conflict = NativeMenus.ShowContextMenuAsync(second, Point(), secondItems)
                        Check(conflict.IsCompleted && conflict.Result.Status == NativeMenuStatus.Busy, "Owner chain is Busy before launch")
                        child.RequestClose()
                        let closeDeadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 5
                        while child.IsOpen && Stopwatch.GetTimestamp() < closeDeadline {
                            await NextTickAsync(second, 5.0)
                        }
                        Check(pending.IsCompleted && pending.Result.Status == NativeMenuStatus.OwnerClosed && !child.IsOpen,
                            "Owner close before native launch completes once")
                    }
                    if OperatingSystem.IsWindows() {
                        await NativeMenuWindowsSmoke.RunAsync(first, second, firstBar, secondBar, firstItems, secondItems, () -> firstCount, () -> secondCount)
                    } else if !OperatingSystem.IsMacOS() {
                        Check(firstBar.SetItems(firstItems).Status == NativeMenuStatus.Unsupported, "Unsupported native bar")
                        Check(NativeMenus.ShowContextMenuAsync(first, Point(), firstItems).Result.Status == NativeMenuStatus.Unsupported,
                            "Unsupported native context menu")
                    } else {
                        let application = NativeMenuMac.Send(NativeMenuMac.Class("NSApplication"), NativeMenuMac.Sel("sharedApplication"))
                        let original = NativeMenuMac.Send(application, NativeMenuMac.Sel("mainMenu"))
                        let services = NativeMenuMac.Send(application, NativeMenuMac.Sel("servicesMenu"))
                        let windows = NativeMenuMac.Send(application, NativeMenuMac.Sel("windowsMenu"))
                        Check(firstBar.SetItems(firstItems).Status == NativeMenuStatus.Success, "Install first bar")
                        Check(secondBar.SetItems(secondItems).Status == NativeMenuStatus.Success, "Install second bar")
                        NativeMenuMac.KeyWindow("Native menu first")
                        await NextTickAsync(second)
                        NativeMenuMac.Equivalent("x")
                        await NextTickAsync(second)
                        Check(firstCount == 1 && secondCount == 0, "First window accelerator routes once")
                        NativeMenuMac.KeyWindow("Native menu second")
                        await NextTickAsync(second)
                        NativeMenuMac.Equivalent("x")
                        await NextTickAsync(second)
                        Check(firstCount == 1 && secondCount == 1, "Second window accelerator routes once")
                        Check(NativeMenuMac.Send(application, NativeMenuMac.Sel("servicesMenu")) == services, "Preserve Services menu")
                        Check(NativeMenuMac.Send(application, NativeMenuMac.Sel("windowsMenu")) == windows, "Preserve system Window menu")
                        Console.WriteLine("macOS menu accelerators passed.")
                        NativeMenuMac.ObserveTracking()
                        try {
                            NativeMenuMac.SelectContext = true
                            let context = NativeMenus.ShowContextMenuAsync(
                                second, Point{X: 10.0, Y: 10.0},
                                []NativeMenuItem{NativeMenuItem{Id: "context", Text: "Context"}}
                            )
                            Check(!context.IsCompleted, "Context launch is queued")
                            Check(NativeMenus.ShowContextMenuAsync(second, Point(), firstItems).Result.Status == NativeMenuStatus.Busy,
                                "Concurrent context menu is Busy")
                            let contextResult = await context
                            Check(contextResult.Status == NativeMenuStatus.Success && contextResult.ItemId == "context",
                                "Context selection completes once with its ID: ${contextResult.Status}, ${contextResult.ItemId}, ${contextResult.Error}")
                            Console.WriteLine("macOS native context selection passed.")
                            Check(secondCount == 1, "Context selection has no bar callback")
                            NativeMenuMac.SelectContext = false
                            let cancelled = NativeMenus.ShowContextMenuAsync(second, Point(), firstItems)
                            let cancelledResult = await cancelled
                            Check(cancelledResult.Status == NativeMenuStatus.Cancelled && cancelledResult.ItemId == "",
                                "Context cancellation is explicit")
                        } finally {
                            NativeMenuMac.StopObserving()
                        }
                        secondBar.Dispose()
                        firstBar.Dispose()
                        Check(NativeMenuMac.Send(application, NativeMenuMac.Sel("mainMenu")) == original, "Restore captured default menu")
                    }
                    first.RequestClose()
                    Console.WriteLine("Native menu smoke passed.")
                }, 45000.0)
            } finally {
                first.RequestClose()
                second.RequestClose()
                if first.IsOpen { Application.Run(first) }
                else if second.IsOpen { Application.Run(second) }
            }
        } finally {
            portal?.Dispose()
        }
    }
}
