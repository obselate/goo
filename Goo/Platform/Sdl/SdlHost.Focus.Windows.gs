package Goo

import Hexa.NET.SDL3
import System
import System.Runtime.InteropServices

@StructLayout(LayoutKind.Sequential)
private struct WindowsGuiThreadRect {
  var Left int32
  var Top int32
  var Right int32
  var Bottom int32
}

@StructLayout(LayoutKind.Sequential)
private struct WindowsGuiThreadInfo {
  var Size uint32
  var Flags uint32
  var Active nint
  var Focus nint
  var Capture nint
  var MenuOwner nint
  var MoveSize nint
  var Caret nint
  var CaretRect WindowsGuiThreadRect
}

@UnmanagedFunctionPointer(CallingConvention.Winapi)
internal delegate SdlFocusSubclass(window nint, message uint32, wparam nuint, lparam nint, id nuint, data nuint) nint;

internal unsafe partial class SdlHost {
  private var focusSubclass SdlFocusSubclass?
  private var focusWindow nint
  private var keyboardFocused bool

  shared {
    @DllImport("comctl32.dll")
    private func SetWindowSubclass(window nint, callback SdlFocusSubclass, id nuint, data nuint) int32;
    @DllImport("comctl32.dll")
    private func RemoveWindowSubclass(window nint, callback SdlFocusSubclass, id nuint) int32;
    @DllImport("comctl32.dll")
    private func DefSubclassProc(window nint, message uint32, wparam nuint, lparam nint) nint;
    @DllImport("user32.dll")
    private func GetFocus() nint;
    @DllImport("user32.dll")
    private func SetFocus(window nint) nint;
    @DllImport("user32.dll")
    private func IsChild(parent nint, child nint) int32;
    @DllImport("user32.dll")
    private func GetGUIThreadInfo(threadId uint32, ref info WindowsGuiThreadInfo) int32;
    @DllImport("user32.dll", EntryPoint: "GetWindowLongPtrW")
    private func GetWindowLongPtr(window nint, index int32) nint;
  }

  private func HasDescendantFocus(parent nint) bool {
    if parent == nint(0) { return false }
    let local = GetFocus()
    if local != nint(0) {
      return local != parent && IsChild(parent, local) != 0
    }
    var info = WindowsGuiThreadInfo{Size: uint32(Marshal.SizeOf[WindowsGuiThreadInfo]())}
    if GetGUIThreadInfo(0u, ref info) != 0 && info.Focus != nint(0) {
      return info.Focus != parent && IsChild(parent, info.Focus) != 0
    }
    return false
  }

  private func ShouldReclaimFocus(parent nint) bool {
    if parent == nint(0) || (GetWindowLongPtr(parent, -20) & nint(0x08000000)) != nint(0) {
      return false
    }
    if HasDescendantFocus(parent) { return true }
    if GetFocus() != parent {
      var info = WindowsGuiThreadInfo{Size: uint32(Marshal.SizeOf[WindowsGuiThreadInfo]())}
      if GetGUIThreadInfo(0u, ref info) != 0 && info.Active == parent && info.Focus != parent {
        return true
      }
    }
    return false
  }

  private func BindNativeFocus() {
    if !OperatingSystem.IsWindows() { return }
    let handle = NativePointer(NativeProperties(WindowHandle), "SDL.window.win32.hwnd", nint(0))
    if handle == nint(0) { return }
    let callback SdlFocusSubclass = DispatchNativeFocus
    if SetWindowSubclass(handle, callback, nuint(0x4746), nuint(0)) == 0 { return }
    focusWindow = handle
    focusSubclass = callback
  }

  private func UnbindNativeFocus() {
    guard let callback = focusSubclass else { return }
    RemoveWindowSubclass(focusWindow, callback, nuint(0x4746))
    focusSubclass = nil
    focusWindow = nint(0)
  }

  private func DispatchNativeFocus(handle nint, message uint32, wparam nuint, lparam nint, id nuint, data nuint) nint {
    if message == 0x84u || message == 0x2A2u || message == 0x2A3u || (message >= 0xA0u && message <= 0xA3u) {
      return DispatchMaximizeButton(handle, message, wparam, lparam)
    }
    if message == 0x7u || message == 0x8u {
      var nativeEvent SDLEvent
      nativeEvent.Window.Type = message == 0x7u ? SDLEventType.WindowFocusGained : SDLEventType.WindowFocusLost
      nativeEvent.Window.WindowID = windowId
      SDL.PeepEvents(&nativeEvent, 1, SDLEventAction.Addevent, 0u, 0u)
    } else if message == 0x201u || message == 0x204u || message == 0x207u || message == 0x20Bu || message == 0x246u {
      if ShouldReclaimFocus(handle) {
        SetFocus(handle)
      } else if GetFocus() == handle && !keyboardFocused && !HasDescendantFocus(handle) {
        RaiseFocusChanged(true)
      }
    }
    return DefSubclassProc(handle, message, wparam, lparam)
  }

  private func SyncRestoredFocus() {
    if !OperatingSystem.IsWindows() || focusSubclass == nil || focusWindow == nint(0) { return }
    if HasDescendantFocus(focusWindow) { return }
    if GetFocus() == focusWindow {
      RaiseFocusChanged(true)
    }
  }

  private func RaiseFocusChanged(value bool) {
    if focusSubclass != nil && keyboardFocused == value { return }
    if value && focusSubclass != nil && HasDescendantFocus(focusWindow) { return }
    keyboardFocused = value
    FocusChanged?.Invoke(value)
  }
}
