package GooPackageSmoke

import Goo
import System
import System.Runtime.InteropServices

class NativeBackdropProbe {
    shared {
        internal func Verify(window Window) {
            let expectedTheme = switch window.ThemeMode {
                case ThemeMode.Dark: SystemTheme.Dark
                case ThemeMode.Light: SystemTheme.Light
                case _: window.Preferences.Theme
            }
            if OperatingSystem.IsWindowsVersionAtLeast(10, 0, 22621) && window.BackdropAvailable {
                let native = FindWindow(nint(0), window.Title)
                BackdropRequire(native != nint(0), "Backdrop HWND was not found")
                var process uint32
                GetWindowThreadProcessId(native, out process)
                BackdropRequire(process == uint32(Environment.ProcessId), "Backdrop HWND belongs to another process")
                var dark int32
                BackdropRequire(DwmGetWindowAttribute(native, 20u, out dark, 4u) >= 0
                    && (dark != 0) == (expectedTheme == SystemTheme.Dark), "DWM did not apply the requested frame theme")
            }
            if OperatingSystem.IsMacOS() {
                let windows = Send(Send(objc_getClass("NSApplication"), sel_registerName("sharedApplication")),
                    sel_registerName("windows"))
                let count = int32(Send(windows, sel_registerName("count")))
                var effect nint
                for i in 0 ... count {
                    let native = SendArg(windows, sel_registerName("objectAtIndex:"), nint(i))
                    let title = Send(Send(native, sel_registerName("title")), sel_registerName("UTF8String"))
                    if Marshal.PtrToStringUTF8(title) != window.Title { continue }
                    let appearance = Send(native, sel_registerName("appearance"))
                    if window.ThemeMode == ThemeMode.System {
                        BackdropRequire(appearance == nint(0), "AppKit appearance did not return to system policy")
                    } else {
                        let name = Send(Send(appearance, sel_registerName("name")), sel_registerName("UTF8String"))
                        let expected = window.ThemeMode == ThemeMode.Dark ? "NSAppearanceNameDarkAqua" : "NSAppearanceNameAqua"
                        BackdropRequire(Marshal.PtrToStringUTF8(name) == expected, "AppKit frame theme did not update")
                    }
                    BackdropRequire(((Send(native, sel_registerName("styleMask")) & nint(32768)) != nint(0))
                        == window.ContentUnderTitlebar, "AppKit full-size content style did not update")
                    let views = Send(Send(native, sel_registerName("contentView")), sel_registerName("subviews"))
                    let viewCount = int32(Send(views, sel_registerName("count")))
                    for j in 0 ... viewCount {
                        let view = SendArg(views, sel_registerName("objectAtIndex:"), nint(j))
                        if IsKind(view, sel_registerName("isKindOfClass:"), objc_getClass("NSVisualEffectView")) != 0 {
                            effect = view
                        }
                    }
                }
                BackdropRequire(effect != nint(0), "AppKit backdrop view was not found")
                BackdropRequire((GetBool(effect, sel_registerName("isHidden")) == 0) == window.BackdropAvailable,
                    "AppKit fallback visibility did not match availability")
            }
        }

        @DllImport("user32.dll", EntryPoint: "FindWindowW", CharSet: CharSet.Unicode)
        private func FindWindow(className nint, title string) nint;
        @DllImport("user32.dll") private func GetWindowThreadProcessId(window nint, out process uint32) uint32;
        @DllImport("dwmapi.dll") private func DwmGetWindowAttribute(window nint, attribute uint32,
            out value int32, size uint32) int32;
        @DllImport("/usr/lib/libobjc.A.dylib") private func objc_getClass(name string) nint;
        @DllImport("/usr/lib/libobjc.A.dylib") private func sel_registerName(name string) nint;
        @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend") private func Send(receiver nint, selector nint) nint;
        @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend") private func SendArg(receiver nint, selector nint, value nint) nint;
        @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend") private func GetBool(receiver nint, selector nint) uint8;
        @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend") private func IsKind(receiver nint, selector nint, type nint) uint8;
        @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend") private func GetImage(receiver nint, selector nint,
            rect nint, context nint, hints nint) nint;
        @DllImport("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics") private func CGImageGetWidth(image nint) nuint;
        @DllImport("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics") private func CGImageGetHeight(image nint) nuint;
        @DllImport("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics") private func CGImageGetBytesPerRow(image nint) nuint;
        @DllImport("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics") private func CGImageGetDataProvider(image nint) nint;
        @DllImport("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics") private func CGDataProviderCopyData(provider nint) nint;
        @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation") private func CFDataGetBytePtr(data nint) nint;
        @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation") private func CFRelease(value nint);
    }
}
