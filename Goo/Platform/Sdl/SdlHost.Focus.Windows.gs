package Goo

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

internal unsafe partial class SdlHost {
  private var focusHookInstalled bool
  private var focusWindow nint
  private var keyboardFocused bool

  shared {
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
    if !WindowsBackdrop.RegisterHost(handle, this) { return }
    focusWindow = handle
    focusHookInstalled = true
  }

  private func UnbindNativeFocus() {
    if !focusHookInstalled { return }
    WindowsBackdrop.UnregisterHost(focusWindow, this)
    focusHookInstalled = false
    focusWindow = nint(0)
  }

  internal func TryHandleWindowsTitlebarDoubleClick(handle nint, lparam nint) bool {
    guard let binding = TitlebarBinding else { return false }
    var point = UnpackPoint(lparam)
    return ScreenToClient(handle, ref point) != 0
      && binding.Owner.NativeTitlebarDoubleClick(float64(point.X), float64(point.Y))
  }

  internal func ObserveWindowsFocusMessage(handle nint, message uint32) {
    if message == 0x7u || message == 0x8u {
      var nativeEvent = SDLEvent{}
      nativeEvent.Window.Type = message == 0x7u ? SDLEventType.WindowFocusGained : SDLEventType.WindowFocusLost
      nativeEvent.Window.WindowID = windowId
      PeepEventNative(ref nativeEvent, 1, int32(SDLEventAction.Addevent), 0u, 0u)
    } else if message == 0x201u || message == 0x204u || message == 0x207u || message == 0x20Bu || message == 0x246u {
      if ShouldReclaimFocus(handle) {
        SetFocus(handle)
      } else if GetFocus() == handle && !keyboardFocused && !HasDescendantFocus(handle) {
        RaiseFocusChanged(true)
      }
    }
  }

  private func SyncRestoredFocus() {
    if !OperatingSystem.IsWindows() || !focusHookInstalled || focusWindow == nint(0) { return }
    if HasDescendantFocus(focusWindow) { return }
    if GetFocus() == focusWindow {
      RaiseFocusChanged(true)
    }
  }

  private func RaiseFocusChanged(value bool) {
    if focusHookInstalled && keyboardFocused == value { return }
    if value && focusHookInstalled && HasDescendantFocus(focusWindow) { return }
    keyboardFocused = value
    FocusChanged?.Invoke(value)
  }
}
