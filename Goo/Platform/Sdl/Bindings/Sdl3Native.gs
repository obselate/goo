package Goo

import System
import System.Runtime.InteropServices

internal unsafe class SDL {
  shared {
    internal const SDL_BUTTON_LEFT uint8 = uint8(1)
    internal const SDL_BUTTON_MIDDLE uint8 = uint8(2)
    internal const SDL_BUTTON_RIGHT uint8 = uint8(3)
    internal const SDL_BUTTON_X1 uint8 = uint8(4)
    internal const SDL_BUTTON_X2 uint8 = uint8(5)

    internal const SDL_KMOD_LSHIFT uint16 = uint16(0x0001)
    internal const SDL_KMOD_RSHIFT uint16 = uint16(0x0002)
    internal const SDL_KMOD_LCTRL uint16 = uint16(0x0040)
    internal const SDL_KMOD_RCTRL uint16 = uint16(0x0080)
    internal const SDL_KMOD_LALT uint16 = uint16(0x0100)
    internal const SDL_KMOD_RALT uint16 = uint16(0x0200)
    internal const SDL_KMOD_LGUI uint16 = uint16(0x0400)
    internal const SDL_KMOD_RGUI uint16 = uint16(0x0800)

    internal const SDL_HINT_VIDEO_DRIVER string = "SDL_VIDEO_DRIVER"
    internal const SDL_HINT_MOUSE_FOCUS_CLICKTHROUGH string = "SDL_MOUSE_FOCUS_CLICKTHROUGH"
    internal const SDL_HINT_QUIT_ON_LAST_WINDOW_CLOSE string = "SDL_QUIT_ON_LAST_WINDOW_CLOSE"
    internal const SDL_HINT_MAC_SCROLL_MOMENTUM string = "SDL_MAC_SCROLL_MOMENTUM"

    @DllImport("SDL3", EntryPoint: "SDL_InitSubSystem", CallingConvention: CallingConvention.Cdecl)
    private func SDL_InitSubSystem(flags uint32) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_QuitSubSystem", CallingConvention: CallingConvention.Cdecl)
    private func SDL_QuitSubSystem(flags uint32);

    @DllImport("SDL3", EntryPoint: "SDL_WasInit", CallingConvention: CallingConvention.Cdecl)
    private func SDL_WasInit(flags uint32) uint32;

    @DllImport("SDL3", EntryPoint: "SDL_IsMainThread", CallingConvention: CallingConvention.Cdecl)
    private func SDL_IsMainThread() uint8;

    @DllImport("SDL3", EntryPoint: "SDL_SetAppMetadata", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetAppMetadata(
      @MarshalAs(UnmanagedType.LPUTF8Str) appname string,
      @MarshalAs(UnmanagedType.LPUTF8Str) appversion string,
      @MarshalAs(UnmanagedType.LPUTF8Str) appidentifier string
    ) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_GetError", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetError() nint;

    @DllImport("SDL3", EntryPoint: "SDL_ClearError", CallingConvention: CallingConvention.Cdecl)
    private func SDL_ClearError() uint8;

    @DllImport("SDL3", EntryPoint: "SDL_free", CallingConvention: CallingConvention.Cdecl)
    private func SDL_free(mem *void);

    @DllImport("SDL3", EntryPoint: "SDL_Delay", CallingConvention: CallingConvention.Cdecl)
    private func SDL_Delay(ms uint32);

    @DllImport("SDL3", EntryPoint: "SDL_GetEnvironment", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetEnvironment() nint;

    @DllImport("SDL3", EntryPoint: "SDL_SetEnvironmentVariable", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetEnvironmentVariable(
      env nint,
      @MarshalAs(UnmanagedType.LPUTF8Str) name string,
      @MarshalAs(UnmanagedType.LPUTF8Str) value string,
      overwrite uint8
    ) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_RegisterApp", CallingConvention: CallingConvention.Cdecl)
    private func SDL_RegisterApp(@MarshalAs(UnmanagedType.LPUTF8Str) name string, style uint32, instance nint) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_UnregisterApp", CallingConvention: CallingConvention.Cdecl)
    private func SDL_UnregisterApp();

    @DllImport("SDL3", EntryPoint: "SDL_SetWindowsMessageHook", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetWindowsMessageHook(callback nint, data nint);

    internal func InitSubSystem(flags uint32) bool -> SDL_InitSubSystem(flags) != uint8(0)
    internal func QuitSubSystem(flags uint32) -> SDL_QuitSubSystem(flags)
    internal func WasInit(flags uint32) uint32 -> SDL_WasInit(flags)
    internal func IsMainThread() bool -> SDL_IsMainThread() != uint8(0)
    internal func SetAppMetadata(appname string, appversion string, appidentifier string) bool ->
      SDL_SetAppMetadata(appname, appversion, appidentifier) != uint8(0)
    internal func GetErrorS() string -> Marshal.PtrToStringUTF8(SDL_GetError()) ?? ""
    internal func ClearError() bool -> SDL_ClearError() != uint8(0)
    internal func Free(mem *void) -> SDL_free(mem)
    internal func Free(mem *uint8) -> SDL_free(*void(mem))
    internal func Free(mem **uint8) -> SDL_free(*void(mem))
    internal func Free(mem *uint32) -> SDL_free(*void(mem))
    internal func Free(mem **SDLLocale) -> SDL_free(*void(mem))
    internal func Delay(ms uint32) -> SDL_Delay(ms)
    internal func GetEnvironment() nint -> SDL_GetEnvironment()
    internal func SetEnvironmentVariable(env nint, name string, value string, overwrite bool) bool ->
      SDL_SetEnvironmentVariable(env, name, value, overwrite ? uint8(1) : uint8(0)) != uint8(0)
    internal func RegisterApp(name string, style uint32, instance nint) bool ->
      SDL_RegisterApp(name, style, instance) != uint8(0)
    internal func UnregisterApp() -> SDL_UnregisterApp()
    internal func SetWindowsMessageHook(callback nint, data nint) -> SDL_SetWindowsMessageHook(callback, data)

    @DllImport("SDL3", EntryPoint: "SDL_GetHint", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetHint(@MarshalAs(UnmanagedType.LPUTF8Str) name string) *uint8;

    @DllImport("SDL3", EntryPoint: "SDL_SetHint", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetHint(
      @MarshalAs(UnmanagedType.LPUTF8Str) name string,
      @MarshalAs(UnmanagedType.LPUTF8Str) value string
    ) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_SetHintWithPriority", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetHintWithPriority(
      @MarshalAs(UnmanagedType.LPUTF8Str) name string,
      @MarshalAs(UnmanagedType.LPUTF8Str) value string,
      priority int32
    ) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_ResetHint", CallingConvention: CallingConvention.Cdecl)
    private func SDL_ResetHint(@MarshalAs(UnmanagedType.LPUTF8Str) name string) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_GetGlobalProperties", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetGlobalProperties() uint32;

    @DllImport("SDL3", EntryPoint: "SDL_CreateProperties", CallingConvention: CallingConvention.Cdecl)
    private func SDL_CreateProperties() uint32;

    @DllImport("SDL3", EntryPoint: "SDL_DestroyProperties", CallingConvention: CallingConvention.Cdecl)
    private func SDL_DestroyProperties(props uint32);

    @DllImport("SDL3", EntryPoint: "SDL_GetPointerProperty", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetPointerProperty(
      props uint32,
      @MarshalAs(UnmanagedType.LPUTF8Str) name string,
      defaultValue *void
    ) *void;

    @DllImport("SDL3", EntryPoint: "SDL_GetPointerProperty", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetPointerProperty_raw(
      props uint32,
      @MarshalAs(UnmanagedType.LPUTF8Str) name string,
      defaultValue nint
    ) nint;

    @DllImport("SDL3", EntryPoint: "SDL_GetStringProperty", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetStringProperty(
      props uint32,
      @MarshalAs(UnmanagedType.LPUTF8Str) name string,
      defaultValue nint
    ) nint;

    @DllImport("SDL3", EntryPoint: "SDL_GetNumberProperty", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetNumberProperty(
      props uint32,
      @MarshalAs(UnmanagedType.LPUTF8Str) name string,
      defaultValue int64
    ) int64;

    @DllImport("SDL3", EntryPoint: "SDL_SetPointerProperty", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetPointerProperty(
      props uint32,
      @MarshalAs(UnmanagedType.LPUTF8Str) name string,
      value nint
    ) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_SetStringProperty", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetStringProperty(
      props uint32,
      @MarshalAs(UnmanagedType.LPUTF8Str) name string,
      @MarshalAs(UnmanagedType.LPUTF8Str) value string
    ) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_SetNumberProperty", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetNumberProperty(
      props uint32,
      @MarshalAs(UnmanagedType.LPUTF8Str) name string,
      value int64
    ) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_GetBooleanProperty", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetBooleanProperty(
      props uint32,
      @MarshalAs(UnmanagedType.LPUTF8Str) name string,
      defaultValue uint8
    ) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_SetBooleanProperty", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetBooleanProperty(
      props uint32,
      @MarshalAs(UnmanagedType.LPUTF8Str) name string,
      value uint8
    ) uint8;

    internal func GetHint(name string) *uint8 -> SDL_GetHint(name)
    internal func SetHint(name string, value string) bool -> SDL_SetHint(name, value) != uint8(0)
    internal func SetHintWithPriority(name string, value string, priority SDLHintPriority) bool ->
      SDL_SetHintWithPriority(name, value, int32(priority)) != uint8(0)
    internal func ResetHint(name string) bool -> SDL_ResetHint(name) != uint8(0)
    internal func GetGlobalProperties() uint32 -> SDL_GetGlobalProperties()
    internal func CreateProperties() uint32 -> SDL_CreateProperties()
    internal func DestroyProperties(props uint32) -> SDL_DestroyProperties(props)
    internal func GetPointerProperty(props uint32, name string, defaultValue *void) *void ->
      SDL_GetPointerProperty(props, name, defaultValue)
    internal func GetPointerPropertyRaw(props uint32, name string, defaultValue nint) nint ->
      SDL_GetPointerProperty_raw(props, name, defaultValue)
    internal func GetStringPropertyS(props uint32, name string) string ->
      Marshal.PtrToStringUTF8(SDL_GetStringProperty(props, name, nint(0))) ?? ""
    internal func GetNumberPropertyRaw(props uint32, name string, defaultValue int64) int64 ->
      SDL_GetNumberProperty(props, name, defaultValue)
    internal func SetPointerProperty(props uint32, name string, value nint) bool ->
      SDL_SetPointerProperty(props, name, value) != uint8(0)
    internal func SetPointerProperty(props uint32, name string, value *void) bool ->
      SDL_SetPointerProperty(props, name, nint(value)) != uint8(0)
    internal func SetStringProperty(props uint32, name string, value string) bool ->
      SDL_SetStringProperty(props, name, value) != uint8(0)
    internal func SetNumberProperty(props uint32, name string, value int64) bool ->
      SDL_SetNumberProperty(props, name, value) != uint8(0)
    internal func GetBooleanProperty(props uint32, name string, defaultValue bool) bool ->
      SDL_GetBooleanProperty(props, name, defaultValue ? uint8(1) : uint8(0)) != uint8(0)
    internal func SetBooleanProperty(props uint32, name string, value bool) bool ->
      SDL_SetBooleanProperty(props, name, value ? uint8(1) : uint8(0)) != uint8(0)

    @DllImport("SDL3", EntryPoint: "SDL_GetCurrentVideoDriver", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetCurrentVideoDriver() *uint8;

    @DllImport("SDL3", EntryPoint: "SDL_GetSystemTheme", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetSystemTheme() int32;

    @DllImport("SDL3", EntryPoint: "SDL_GetPreferredLocales", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetPreferredLocales(ref count int32) **SDLLocale;

    @DllImport("SDL3", EntryPoint: "SDL_GetDisplays", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetDisplays(count *int32) *uint32;

    @DllImport("SDL3", EntryPoint: "SDL_GetPrimaryDisplay", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetPrimaryDisplay() uint32;

    @DllImport("SDL3", EntryPoint: "SDL_GetDisplayProperties", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetDisplayProperties(displayID uint32) uint32;

    @DllImport("SDL3", EntryPoint: "SDL_GetDisplayName", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetDisplayName(displayID uint32) *uint8;

    @DllImport("SDL3", EntryPoint: "SDL_GetDisplayBounds", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetDisplayBounds(displayID uint32, rect *SDLRect) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_GetDisplayUsableBounds", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetDisplayUsableBounds(displayID uint32, rect *SDLRect) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_GetDisplayContentScale", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetDisplayContentScale(displayID uint32) float32;

    @DllImport("SDL3", EntryPoint: "SDL_GetDisplayForRect", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetDisplayForRect(in rect SDLRect) uint32;

    @DllImport("SDL3", EntryPoint: "SDL_GetDisplayForWindow", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetDisplayForWindow(window nint) uint32;

    @DllImport("SDL3", EntryPoint: "SDL_GetDesktopDisplayMode", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetDesktopDisplayMode(displayID uint32) *SDLDisplayMode;

    @DllImport("SDL3", EntryPoint: "SDL_GetCurrentDisplayMode", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetCurrentDisplayMode(displayID uint32) *SDLDisplayMode;

    internal func GetCurrentVideoDriver() *uint8 -> SDL_GetCurrentVideoDriver()
    internal func GetSystemTheme() SDLSystemTheme -> SDLSystemTheme(SDL_GetSystemTheme())
    internal func GetPreferredLocales(ref count int32) SDLLocalePtrPtr ->
      SDLLocalePtrPtr(SDL_GetPreferredLocales(ref count))
    internal func GetDisplays(count *int32) *uint32 -> SDL_GetDisplays(count)
    internal func GetPrimaryDisplay() uint32 -> SDL_GetPrimaryDisplay()
    internal func GetDisplayProperties(displayID uint32) uint32 -> SDL_GetDisplayProperties(displayID)
    internal func GetDisplayName(displayID uint32) *uint8 -> SDL_GetDisplayName(displayID)
    internal func GetDisplayBounds(displayID uint32, rect *SDLRect) bool ->
      SDL_GetDisplayBounds(displayID, rect) != uint8(0)
    internal func GetDisplayUsableBounds(displayID uint32, rect *SDLRect) bool ->
      SDL_GetDisplayUsableBounds(displayID, rect) != uint8(0)
    internal func GetDisplayContentScale(displayID uint32) float32 -> SDL_GetDisplayContentScale(displayID)
    internal func GetDisplayForRect(in rect SDLRect) uint32 -> SDL_GetDisplayForRect(in rect)
    internal func GetDisplayForWindow(window SDLWindowPtr) uint32 -> SDL_GetDisplayForWindow(window.Handle)
    internal func GetDesktopDisplayMode(displayID uint32) SDLDisplayModePtr ->
      SDLDisplayModePtr(SDL_GetDesktopDisplayMode(displayID))
    internal func GetCurrentDisplayMode(displayID uint32) SDLDisplayModePtr ->
      SDLDisplayModePtr(SDL_GetCurrentDisplayMode(displayID))

    @DllImport("SDL3", EntryPoint: "SDL_CreateWindowWithProperties", CallingConvention: CallingConvention.Cdecl)
    private func SDL_CreateWindowWithProperties(props uint32) nint;

    @DllImport("SDL3", EntryPoint: "SDL_CreatePopupWindow", CallingConvention: CallingConvention.Cdecl)
    private func SDL_CreatePopupWindow(parent nint, offsetX int32, offsetY int32, w int32, h int32, flags uint64) nint;

    @DllImport("SDL3", EntryPoint: "SDL_DestroyWindow", CallingConvention: CallingConvention.Cdecl)
    private func SDL_DestroyWindow(window nint);

    @DllImport("SDL3", EntryPoint: "SDL_GetWindowID", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetWindowID(window nint) uint32;

    @DllImport("SDL3", EntryPoint: "SDL_GetWindowProperties", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetWindowProperties(window nint) uint32;

    @DllImport("SDL3", EntryPoint: "SDL_GetWindowFlags", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetWindowFlags(window nint) uint64;

    @DllImport("SDL3", EntryPoint: "SDL_GetWindowDisplayScale", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetWindowDisplayScale(window nint) float32;

    @DllImport("SDL3", EntryPoint: "SDL_GetWindowPixelDensity", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetWindowPixelDensity(window nint) float32;

    @DllImport("SDL3", EntryPoint: "SDL_GetWindowPosition", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetWindowPosition(window nint, x *int32, y *int32) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_GetWindowSize", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetWindowSize(window nint, w *int32, h *int32) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_GetWindowSize", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetWindowSize_ref(window nint, ref w int32, ref h int32) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_GetWindowSizeInPixels", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetWindowSizeInPixels(window nint, w *int32, h *int32) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_GetWindowSizeInPixels", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetWindowSizeInPixels_ref(window nint, ref w int32, ref h int32) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_GetWindowBordersSize", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetWindowBordersSize(window nint, top *int32, left *int32, bottom *int32, right *int32) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_GetWindowSafeArea", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetWindowSafeArea(window nint, ref rect SDLRect) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_SetWindowTitle", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetWindowTitle(window nint, @MarshalAs(UnmanagedType.LPUTF8Str) title string) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_SetWindowIcon", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetWindowIcon(window nint, icon *SDLSurface) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_SetWindowPosition", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetWindowPosition(window nint, x int32, y int32) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_SetWindowSize", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetWindowSize(window nint, w int32, h int32) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_SetWindowMinimumSize", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetWindowMinimumSize(window nint, minW int32, minH int32) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_SetWindowMaximumSize", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetWindowMaximumSize(window nint, maxW int32, maxH int32) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_SetWindowBordered", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetWindowBordered(window nint, bordered uint8) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_SetWindowResizable", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetWindowResizable(window nint, resizable uint8) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_SetWindowAlwaysOnTop", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetWindowAlwaysOnTop(window nint, onTop uint8) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_SetWindowFocusable", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetWindowFocusable(window nint, focusable uint8) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_SetWindowFullscreen", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetWindowFullscreen(window nint, fullscreen uint8) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_SetWindowParent", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetWindowParent(window nint, parent nint) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_SetWindowModal", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetWindowModal(window nint, modal uint8) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_ShowWindow", CallingConvention: CallingConvention.Cdecl)
    private func SDL_ShowWindow(window nint) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_HideWindow", CallingConvention: CallingConvention.Cdecl)
    private func SDL_HideWindow(window nint) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_RaiseWindow", CallingConvention: CallingConvention.Cdecl)
    private func SDL_RaiseWindow(window nint) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_MaximizeWindow", CallingConvention: CallingConvention.Cdecl)
    private func SDL_MaximizeWindow(window nint) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_MinimizeWindow", CallingConvention: CallingConvention.Cdecl)
    private func SDL_MinimizeWindow(window nint) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_RestoreWindow", CallingConvention: CallingConvention.Cdecl)
    private func SDL_RestoreWindow(window nint) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_SyncWindow", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SyncWindow(window nint) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_ShowWindowSystemMenu", CallingConvention: CallingConvention.Cdecl)
    private func SDL_ShowWindowSystemMenu(window nint, x int32, y int32) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_SetWindowHitTest", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetWindowHitTest(window nint, callback nint, userData nint) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_GetWindowFromID", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetWindowFromID(windowId uint32) nint;

    internal func CreateWindowWithProperties(props uint32) SDLWindowPtr ->
      SDLWindowPtr(SDL_CreateWindowWithProperties(props))
    internal func CreatePopupWindow(parent SDLWindowPtr, offsetX int32, offsetY int32, w int32, h int32, flags uint64) SDLWindowPtr ->
      SDLWindowPtr(SDL_CreatePopupWindow(parent.Handle, offsetX, offsetY, w, h, flags))
    internal func DestroyWindow(window SDLWindowPtr) -> SDL_DestroyWindow(window.Handle)
    internal func GetWindowID(window SDLWindowPtr) uint32 -> SDL_GetWindowID(window.Handle)
    internal func GetWindowProperties(window SDLWindowPtr) uint32 -> SDL_GetWindowProperties(window.Handle)
    internal func GetWindowPropertiesRaw(window nint) uint32 -> SDL_GetWindowProperties(window)
    internal func GetWindowFromIdRaw(windowId uint32) nint -> SDL_GetWindowFromID(windowId)
    internal func SetWindowHitTestRaw(window nint, callback nint, userData nint) bool ->
      SDL_SetWindowHitTest(window, callback, userData) != uint8(0)
    internal func GetWindowFlags(window SDLWindowPtr) uint64 -> SDL_GetWindowFlags(window.Handle)
    internal func GetWindowDisplayScale(window SDLWindowPtr) float32 -> SDL_GetWindowDisplayScale(window.Handle)
    internal func GetWindowPixelDensity(window SDLWindowPtr) float32 -> SDL_GetWindowPixelDensity(window.Handle)
    internal func GetWindowPosition(window SDLWindowPtr, x *int32, y *int32) bool ->
      SDL_GetWindowPosition(window.Handle, x, y) != uint8(0)
    internal func GetWindowSize(window SDLWindowPtr, w *int32, h *int32) bool ->
      SDL_GetWindowSize(window.Handle, w, h) != uint8(0)
    internal func GetWindowSize(window SDLWindowPtr, ref w int32, ref h int32) bool ->
      SDL_GetWindowSize_ref(window.Handle, ref w, ref h) != uint8(0)
    internal func GetWindowSizeInPixels(window SDLWindowPtr, w *int32, h *int32) bool ->
      SDL_GetWindowSizeInPixels(window.Handle, w, h) != uint8(0)
    internal func GetWindowSizeInPixels(window SDLWindowPtr, ref w int32, ref h int32) bool ->
      SDL_GetWindowSizeInPixels_ref(window.Handle, ref w, ref h) != uint8(0)
    internal func GetWindowBordersSize(window SDLWindowPtr, top *int32, left *int32, bottom *int32, right *int32) bool ->
      SDL_GetWindowBordersSize(window.Handle, top, left, bottom, right) != uint8(0)
    internal func GetWindowSafeArea(window SDLWindowPtr, ref rect SDLRect) bool ->
      SDL_GetWindowSafeArea(window.Handle, ref rect) != uint8(0)
    internal func SetWindowTitle(window SDLWindowPtr, title string) bool ->
      SDL_SetWindowTitle(window.Handle, title) != uint8(0)
    internal func SetWindowIcon(window SDLWindowPtr, icon SDLSurfacePtr) bool ->
      SDL_SetWindowIcon(window.Handle, icon.Handle) != uint8(0)
    internal func SetWindowPosition(window SDLWindowPtr, x int32, y int32) bool ->
      SDL_SetWindowPosition(window.Handle, x, y) != uint8(0)
    internal func SetWindowSize(window SDLWindowPtr, w int32, h int32) bool ->
      SDL_SetWindowSize(window.Handle, w, h) != uint8(0)
    internal func SetWindowMinimumSize(window SDLWindowPtr, minW int32, minH int32) bool ->
      SDL_SetWindowMinimumSize(window.Handle, minW, minH) != uint8(0)
    internal func SetWindowMaximumSize(window SDLWindowPtr, maxW int32, maxH int32) bool ->
      SDL_SetWindowMaximumSize(window.Handle, maxW, maxH) != uint8(0)
    internal func SetWindowBordered(window SDLWindowPtr, bordered bool) bool ->
      SDL_SetWindowBordered(window.Handle, bordered ? uint8(1) : uint8(0)) != uint8(0)
    internal func SetWindowResizable(window SDLWindowPtr, resizable bool) bool ->
      SDL_SetWindowResizable(window.Handle, resizable ? uint8(1) : uint8(0)) != uint8(0)
    internal func SetWindowAlwaysOnTop(window SDLWindowPtr, onTop bool) bool ->
      SDL_SetWindowAlwaysOnTop(window.Handle, onTop ? uint8(1) : uint8(0)) != uint8(0)
    internal func SetWindowFocusable(window SDLWindowPtr, focusable bool) bool ->
      SDL_SetWindowFocusable(window.Handle, focusable ? uint8(1) : uint8(0)) != uint8(0)
    internal func SetWindowFullscreen(window SDLWindowPtr, fullscreen bool) bool ->
      SDL_SetWindowFullscreen(window.Handle, fullscreen ? uint8(1) : uint8(0)) != uint8(0)
    internal func SetWindowParent(window SDLWindowPtr, parent SDLWindowPtr) bool ->
      SDL_SetWindowParent(window.Handle, parent.Handle) != uint8(0)
    internal func SetWindowModal(window SDLWindowPtr, modal bool) bool ->
      SDL_SetWindowModal(window.Handle, modal ? uint8(1) : uint8(0)) != uint8(0)
    internal func ShowWindow(window SDLWindowPtr) bool -> SDL_ShowWindow(window.Handle) != uint8(0)
    internal func HideWindow(window SDLWindowPtr) bool -> SDL_HideWindow(window.Handle) != uint8(0)
    internal func RaiseWindow(window SDLWindowPtr) bool -> SDL_RaiseWindow(window.Handle) != uint8(0)
    internal func MaximizeWindow(window SDLWindowPtr) bool -> SDL_MaximizeWindow(window.Handle) != uint8(0)
    internal func MinimizeWindow(window SDLWindowPtr) bool -> SDL_MinimizeWindow(window.Handle) != uint8(0)
    internal func RestoreWindow(window SDLWindowPtr) bool -> SDL_RestoreWindow(window.Handle) != uint8(0)
    internal func SyncWindow(window SDLWindowPtr) bool -> SDL_SyncWindow(window.Handle) != uint8(0)
    internal func ShowWindowSystemMenu(window SDLWindowPtr, x int32, y int32) bool ->
      SDL_ShowWindowSystemMenu(window.Handle, x, y) != uint8(0)

    @DllImport("SDL3", EntryPoint: "SDL_CreateSurface", CallingConvention: CallingConvention.Cdecl)
    private func SDL_CreateSurface(width int32, height int32, format int32) *SDLSurface;

    @DllImport("SDL3", EntryPoint: "SDL_CreateSurfaceFrom", CallingConvention: CallingConvention.Cdecl)
    private func SDL_CreateSurfaceFrom(width int32, height int32, format int32, pixels *void, pitch int32) *SDLSurface;

    @DllImport("SDL3", EntryPoint: "SDL_AddSurfaceAlternateImage", CallingConvention: CallingConvention.Cdecl)
    private func SDL_AddSurfaceAlternateImage(surface *SDLSurface, image *SDLSurface) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_DestroySurface", CallingConvention: CallingConvention.Cdecl)
    private func SDL_DestroySurface(surface *SDLSurface);

    internal func CreateSurface(width int32, height int32, format SDLPixelFormat) SDLSurfacePtr ->
      SDLSurfacePtr(SDL_CreateSurface(width, height, int32(format)))
    internal func CreateSurfaceFrom(width int32, height int32, format SDLPixelFormat, pixels *void, pitch int32) SDLSurfacePtr ->
      SDLSurfacePtr(SDL_CreateSurfaceFrom(width, height, int32(format), pixels, pitch))
    internal func AddSurfaceAlternateImage(surface SDLSurfacePtr, image SDLSurfacePtr) bool ->
      SDL_AddSurfaceAlternateImage(surface.Handle, image.Handle) != uint8(0)
    internal func DestroySurface(surface SDLSurfacePtr) -> SDL_DestroySurface(surface.Handle)

    @DllImport("SDL3", EntryPoint: "SDL_PumpEvents", CallingConvention: CallingConvention.Cdecl)
    private func SDL_PumpEvents();

    @DllImport("SDL3", EntryPoint: "SDL_PeepEvents", CallingConvention: CallingConvention.Cdecl)
    private func SDL_PeepEvents(events *SDLEvent, numevents int32, action int32, minType uint32, maxType uint32) int32;

    @DllImport("SDL3", EntryPoint: "SDL_PeepEvents", CallingConvention: CallingConvention.Cdecl)
    private func SDL_PeepEvents_ref(ref nativeEvent SDLEvent, numevents int32, action int32, minType uint32, maxType uint32) int32;

    @DllImport("SDL3", EntryPoint: "SDL_AddEventWatch", CallingConvention: CallingConvention.Cdecl)
    private func SDL_AddEventWatch(callback nint, userData nint) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_RemoveEventWatch", CallingConvention: CallingConvention.Cdecl)
    private func SDL_RemoveEventWatch(callback nint, userData nint);

    @DllImport("SDL3", EntryPoint: "SDL_PollEvent", CallingConvention: CallingConvention.Cdecl)
    private func SDL_PollEvent(ev *SDLEvent) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_WaitEventTimeout", CallingConvention: CallingConvention.Cdecl)
    private func SDL_WaitEventTimeout(ev *SDLEvent, timeoutMS int32) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_PushEvent", CallingConvention: CallingConvention.Cdecl)
    private func SDL_PushEvent(ev *SDLEvent) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_PushEvent", CallingConvention: CallingConvention.Cdecl)
    private func SDL_PushEvent_ref(ref ev SDLEvent) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_RegisterEvents", CallingConvention: CallingConvention.Cdecl)
    private func SDL_RegisterEvents(numevents int32) uint32;

    internal func PumpEvents() -> SDL_PumpEvents()
    internal func PeepEvents(events *SDLEvent, numevents int32, action SDLEventAction, minType uint32, maxType uint32) int32 ->
      SDL_PeepEvents(events, numevents, int32(action), minType, maxType)
    internal func PeepEvents(events SDLEventPtr, numevents int32, action SDLEventAction, minType uint32, maxType uint32) int32 ->
      SDL_PeepEvents(events.Handle, numevents, int32(action), minType, maxType)
    internal func PeepEvent(ref nativeEvent SDLEvent, numevents int32, action SDLEventAction, minType uint32, maxType uint32) int32 ->
      SDL_PeepEvents_ref(ref nativeEvent, numevents, int32(action), minType, maxType)
    internal func AddEventWatch(callback nint, userData nint) bool ->
      SDL_AddEventWatch(callback, userData) != uint8(0)
    internal func RemoveEventWatch(callback nint, userData nint) -> SDL_RemoveEventWatch(callback, userData)
    internal func PollEvent(ev *SDLEvent) bool -> SDL_PollEvent(ev) != uint8(0)
    internal func WaitEventTimeout(ev *SDLEvent, timeoutMS int32) bool -> SDL_WaitEventTimeout(ev, timeoutMS) != uint8(0)
    internal func PushEvent(ev *SDLEvent) bool -> SDL_PushEvent(ev) != uint8(0)
    internal func PushEvent(ref ev SDLEvent) bool -> SDL_PushEvent_ref(ref ev) != uint8(0)
    internal func RegisterEvents(numevents int32) uint32 -> SDL_RegisterEvents(numevents)

    @DllImport("SDL3", EntryPoint: "SDL_GetKeyboardFocus", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetKeyboardFocus() nint;

    @DllImport("SDL3", EntryPoint: "SDL_GetModState", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetModState() uint16;

    @DllImport("SDL3", EntryPoint: "SDL_StartTextInput", CallingConvention: CallingConvention.Cdecl)
    private func SDL_StartTextInput(window nint) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_StopTextInput", CallingConvention: CallingConvention.Cdecl)
    private func SDL_StopTextInput(window nint) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_SetTextInputArea", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetTextInputArea(window nint, rect *SDLRect, cursor int32) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_GetMouseFocus", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetMouseFocus() nint;

    @DllImport("SDL3", EntryPoint: "SDL_GetMouseState", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetMouseState(x *float32, y *float32) uint32;

    @DllImport("SDL3", EntryPoint: "SDL_CaptureMouse", CallingConvention: CallingConvention.Cdecl)
    private func SDL_CaptureMouse(enabled uint8) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_CreateSystemCursor", CallingConvention: CallingConvention.Cdecl)
    private func SDL_CreateSystemCursor(id int32) nint;

    @DllImport("SDL3", EntryPoint: "SDL_GetDefaultCursor", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetDefaultCursor() nint;

    @DllImport("SDL3", EntryPoint: "SDL_SetCursor", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetCursor(cursor nint) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_DestroyCursor", CallingConvention: CallingConvention.Cdecl)
    private func SDL_DestroyCursor(cursor nint);

    internal func GetKeyboardFocus() SDLWindowPtr -> SDLWindowPtr(SDL_GetKeyboardFocus())
    internal func GetModState() uint16 -> SDL_GetModState()
    internal func StartTextInput(window SDLWindowPtr) bool -> SDL_StartTextInput(window.Handle) != uint8(0)
    internal func StopTextInput(window SDLWindowPtr) bool -> SDL_StopTextInput(window.Handle) != uint8(0)
    internal func SetTextInputArea(window SDLWindowPtr, rect *SDLRect, cursor int32) bool ->
      SDL_SetTextInputArea(window.Handle, rect, cursor) != uint8(0)
    internal func GetMouseFocus() SDLWindowPtr -> SDLWindowPtr(SDL_GetMouseFocus())
    internal func GetMouseState(x *float32, y *float32) uint32 -> SDL_GetMouseState(x, y)
    internal func CaptureMouse(enabled bool) bool -> SDL_CaptureMouse(enabled ? uint8(1) : uint8(0)) != uint8(0)
    internal func CreateSystemCursor(id SDLSystemCursor) SDLCursorPtr -> SDLCursorPtr(SDL_CreateSystemCursor(int32(id)))
    internal func GetDefaultCursor() SDLCursorPtr -> SDLCursorPtr(SDL_GetDefaultCursor())
    internal func SetCursor(cursor SDLCursorPtr) bool -> SDL_SetCursor(cursor.Handle) != uint8(0)
    internal func DestroyCursor(cursor SDLCursorPtr) -> SDL_DestroyCursor(cursor.Handle)

    @DllImport("SDL3", EntryPoint: "SDL_GetClipboardText", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetClipboardText() *uint8;

    @DllImport("SDL3", EntryPoint: "SDL_SetClipboardText", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetClipboardText(@MarshalAs(UnmanagedType.LPUTF8Str) text string) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_ClearClipboardData", CallingConvention: CallingConvention.Cdecl)
    private func SDL_ClearClipboardData() uint8;

    @DllImport("SDL3", EntryPoint: "SDL_GetClipboardData", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetClipboardData(@MarshalAs(UnmanagedType.LPUTF8Str) mimeType string, size *nuint) *void;

    @DllImport("SDL3", EntryPoint: "SDL_GetClipboardMimeTypes", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetClipboardMimeTypes(numMimeTypes *nuint) **uint8;

    @DllImport("SDL3", EntryPoint: "SDL_SetClipboardData", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetClipboardData(callback nint, cleanup nint, userData nint, types nint, count nuint) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_ShowFileDialogWithProperties", CallingConvention: CallingConvention.Cdecl)
    private func SDL_ShowFileDialogWithProperties(kind int32, callback nint, userData nint, props uint32);

    @DllImport("SDL3", EntryPoint: "SDL_ShowMessageBox", CallingConvention: CallingConvention.Cdecl)
    private func SDL_ShowMessageBox(ref data SdlMessageBoxData, out selected int32) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_ShowSimpleMessageBox", CallingConvention: CallingConvention.Cdecl)
    private func SDL_ShowSimpleMessageBox(
      flags uint32,
      @MarshalAs(UnmanagedType.LPUTF8Str) title string,
      @MarshalAs(UnmanagedType.LPUTF8Str) message string,
      window nint
    ) uint8;

    internal func GetClipboardText() *uint8 -> SDL_GetClipboardText()
    internal func SetClipboardText(text string) bool -> SDL_SetClipboardText(text) != uint8(0)
    internal func ClearClipboardData() bool -> SDL_ClearClipboardData() != uint8(0)
    internal func GetClipboardData(mimeType string, size *nuint) *void -> SDL_GetClipboardData(mimeType, size)
    internal func GetClipboardMimeTypes(numMimeTypes *nuint) **uint8 -> SDL_GetClipboardMimeTypes(numMimeTypes)
    internal func SetClipboardData(callback nint, cleanup nint, userData nint, types nint, count nuint) bool ->
      SDL_SetClipboardData(callback, cleanup, userData, types, count) != uint8(0)
    internal func ShowFileDialogWithProperties(kind int32, callback nint, userData nint, props uint32) ->
      SDL_ShowFileDialogWithProperties(kind, callback, userData, props)
    internal func ShowMessageBox(ref data SdlMessageBoxData, out selected int32) bool ->
      SDL_ShowMessageBox(ref data, out selected) != uint8(0)
    internal func ShowSimpleMessageBox(flags uint32, title string, message string, window SDLWindowPtr) bool ->
      SDL_ShowSimpleMessageBox(flags, title, message, window.Handle) != uint8(0)

    @DllImport("SDL3", EntryPoint: "SDL_Vulkan_LoadLibrary", CallingConvention: CallingConvention.Cdecl)
    private func SDL_Vulkan_LoadLibrary(path *uint8) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_Vulkan_UnloadLibrary", CallingConvention: CallingConvention.Cdecl)
    private func SDL_Vulkan_UnloadLibrary();

    @DllImport("SDL3", EntryPoint: "SDL_Vulkan_GetInstanceExtensions", CallingConvention: CallingConvention.Cdecl)
    private func SDL_Vulkan_GetInstanceExtensions(count *uint32) **uint8;

    @DllImport("SDL3", EntryPoint: "SDL_Vulkan_GetVkGetInstanceProcAddr", CallingConvention: CallingConvention.Cdecl)
    private func SDL_Vulkan_GetVkGetInstanceProcAddr() nint;

    @DllImport("SDL3", EntryPoint: "SDL_Vulkan_CreateSurface", CallingConvention: CallingConvention.Cdecl)
    private func SDL_Vulkan_CreateSurface(
      window nint,
      instance nint,
      allocator *VkAllocationCallbacks,
      surface *uint64
    ) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_Vulkan_DestroySurface", CallingConvention: CallingConvention.Cdecl)
    private func SDL_Vulkan_DestroySurface(
      instance nint,
      surface uint64,
      allocator *VkAllocationCallbacks
    );

    internal func VulkanLoadLibrary(path *uint8) bool -> SDL_Vulkan_LoadLibrary(path) != uint8(0)
    internal func VulkanUnloadLibrary() -> SDL_Vulkan_UnloadLibrary()
    internal func VulkanGetInstanceExtensions(count *uint32) **uint8 -> SDL_Vulkan_GetInstanceExtensions(count)
    internal func VulkanGetVkGetInstanceProcAddr() nint -> SDL_Vulkan_GetVkGetInstanceProcAddr()
    internal func VulkanCreateSurface(
      window SDLWindowPtr,
      instance VkInstance,
      allocator *VkAllocationCallbacks,
      surface *VkSurfaceKHR
    ) bool {
      var raw uint64
      if SDL_Vulkan_CreateSurface(window.Handle, instance.Raw, allocator, &raw) == uint8(0) {
        surface[0] = VkSurfaceKHR.Null
        return false
      }
      surface[0] = VkSurfaceKHR(raw)
      return true
    }
    internal func VulkanDestroySurface(
      instance VkInstance,
      surface VkSurfaceKHR,
      allocator *VkAllocationCallbacks
    ) -> SDL_Vulkan_DestroySurface(instance.Raw, surface.Raw, allocator)

    @DllImport("SDL3", EntryPoint: "SDL_GetAudioPlaybackDevices", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetAudioPlaybackDevices(count *int32) *uint32;

    @DllImport("SDL3", EntryPoint: "SDL_GetAudioDeviceName", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetAudioDeviceName(devid uint32) nint;

    @DllImport("SDL3", EntryPoint: "SDL_OpenAudioDevice", CallingConvention: CallingConvention.Cdecl)
    private func SDL_OpenAudioDevice(devid uint32, spec *SDLAudioSpec) uint32;

    @DllImport("SDL3", EntryPoint: "SDL_CloseAudioDevice", CallingConvention: CallingConvention.Cdecl)
    private func SDL_CloseAudioDevice(devid uint32);

    @DllImport("SDL3", EntryPoint: "SDL_ResumeAudioDevice", CallingConvention: CallingConvention.Cdecl)
    private func SDL_ResumeAudioDevice(devid uint32) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_CreateAudioStream", CallingConvention: CallingConvention.Cdecl)
    private func SDL_CreateAudioStream(in srcSpec SDLAudioSpec, dstSpec *SDLAudioSpec) nint;

    @DllImport("SDL3", EntryPoint: "SDL_DestroyAudioStream", CallingConvention: CallingConvention.Cdecl)
    private func SDL_DestroyAudioStream(stream nint);

    @DllImport("SDL3", EntryPoint: "SDL_BindAudioStream", CallingConvention: CallingConvention.Cdecl)
    private func SDL_BindAudioStream(devid uint32, stream nint) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_UnbindAudioStream", CallingConvention: CallingConvention.Cdecl)
    private func SDL_UnbindAudioStream(stream nint);

    @DllImport("SDL3", EntryPoint: "SDL_LockAudioStream", CallingConvention: CallingConvention.Cdecl)
    private func SDL_LockAudioStream(stream nint) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_UnlockAudioStream", CallingConvention: CallingConvention.Cdecl)
    private func SDL_UnlockAudioStream(stream nint) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_SetAudioStreamGain", CallingConvention: CallingConvention.Cdecl)
    private func SDL_SetAudioStreamGain(stream nint, gain float32) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_PutAudioStreamData", CallingConvention: CallingConvention.Cdecl)
    private func SDL_PutAudioStreamData(stream nint, buf nint, len int32) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_FlushAudioStream", CallingConvention: CallingConvention.Cdecl)
    private func SDL_FlushAudioStream(stream nint) uint8;

    @DllImport("SDL3", EntryPoint: "SDL_GetAudioStreamQueued", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetAudioStreamQueued(stream nint) int32;

    @DllImport("SDL3", EntryPoint: "SDL_GetAudioStreamAvailable", CallingConvention: CallingConvention.Cdecl)
    private func SDL_GetAudioStreamAvailable(stream nint) int32;

    internal func GetAudioPlaybackDevices(count *int32) *uint32 -> SDL_GetAudioPlaybackDevices(count)
    internal func GetAudioDeviceNameS(devid uint32) string ->
      Marshal.PtrToStringUTF8(SDL_GetAudioDeviceName(devid)) ?? ""
    internal func OpenAudioDevice(devid uint32, spec SDLAudioSpecPtr) uint32 ->
      SDL_OpenAudioDevice(devid, spec.Handle)
    internal func CloseAudioDevice(devid uint32) -> SDL_CloseAudioDevice(devid)
    internal func ResumeAudioDevice(devid uint32) bool -> SDL_ResumeAudioDevice(devid) != uint8(0)
    internal func CreateAudioStream(in srcSpec SDLAudioSpec, dstSpec SDLAudioSpecPtr) SDLAudioStreamPtr ->
      SDLAudioStreamPtr(SDL_CreateAudioStream(in srcSpec, dstSpec.Handle))
    internal func DestroyAudioStream(stream SDLAudioStreamPtr) -> SDL_DestroyAudioStream(stream.Handle)
    internal func BindAudioStream(devid uint32, stream SDLAudioStreamPtr) bool ->
      SDL_BindAudioStream(devid, stream.Handle) != uint8(0)
    internal func UnbindAudioStream(stream SDLAudioStreamPtr) -> SDL_UnbindAudioStream(stream.Handle)
    internal func LockAudioStream(stream SDLAudioStreamPtr) bool -> SDL_LockAudioStream(stream.Handle) != uint8(0)
    internal func UnlockAudioStream(stream SDLAudioStreamPtr) bool -> SDL_UnlockAudioStream(stream.Handle) != uint8(0)
    internal func SetAudioStreamGain(stream SDLAudioStreamPtr, gain float32) bool ->
      SDL_SetAudioStreamGain(stream.Handle, gain) != uint8(0)
    internal func PutAudioStreamData(stream SDLAudioStreamPtr, buf nint, len int32) bool ->
      SDL_PutAudioStreamData(stream.Handle, buf, len) != uint8(0)
    internal func FlushAudioStream(stream SDLAudioStreamPtr) bool -> SDL_FlushAudioStream(stream.Handle) != uint8(0)
    internal func GetAudioStreamQueued(stream SDLAudioStreamPtr) int32 -> SDL_GetAudioStreamQueued(stream.Handle)
    internal func GetAudioStreamAvailable(stream SDLAudioStreamPtr) int32 -> SDL_GetAudioStreamAvailable(stream.Handle)

    @DllImport("SDL3", EntryPoint: "Goo_GetDataTransferCapabilities", CallingConvention: CallingConvention.Cdecl)
    internal func GooGetDataTransferCapabilities(window nint) uint32;
    @DllImport("SDL3", EntryPoint: "Goo_StartDataDrag", CallingConvention: CallingConvention.Cdecl)
    internal func GooStartDataDrag(window nint, types nint, count uint32, effects uint32,
      nativeObject nint, send nint, completed nint, userData nint) int32;
    @DllImport("SDL3", EntryPoint: "Goo_CancelDataDrag", CallingConvention: CallingConvention.Cdecl)
    internal func GooCancelDataDrag(window nint);
    @DllImport("SDL3", EntryPoint: "Goo_SetDataDropCallback", CallingConvention: CallingConvention.Cdecl)
    internal func GooSetDataDropCallback(window nint, callback nint, userData nint, types nint, count uint32) uint8;
    @DllImport("SDL3", EntryPoint: "Goo_ReceiveDataDrop", CallingConvention: CallingConvention.Cdecl)
    internal func GooReceiveDataDrop(window nint, token uint64, contentType nint) int32;
    @DllImport("SDL3", EntryPoint: "Goo_FinishDataDrop", CallingConvention: CallingConvention.Cdecl)
    internal func GooFinishDataDrop(window nint, token uint64, effect uint32);
    @DllImport("SDL3", EntryPoint: "Goo_ConfigurePopup", CallingConvention: CallingConvention.Cdecl)
    internal func GooConfigurePopup(parent nint, popup nint, timestamp uint64,
      x int32, y int32, width int32, height int32, placement int32) uint8;
    @DllImport("SDL3", EntryPoint: "Goo_SetWindowResizeBorder", CallingConvention: CallingConvention.Cdecl)
    internal func GooSetWindowResizeBorder(window nint, size int32) uint8;
    @DllImport("SDL3", EntryPoint: "Goo_WaylandVulkanGeometryVersion", CallingConvention: CallingConvention.Cdecl)
    internal func GooWaylandVulkanGeometryVersion(window nint) uint64;
    @DllImport("SDL3", EntryPoint: "Goo_WaylandVulkanFrameReady", CallingConvention: CallingConvention.Cdecl)
    internal func GooWaylandVulkanFrameReady(window nint) uint8;
    @DllImport("SDL3", EntryPoint: "Goo_PrepareWaylandVulkanFrame", CallingConvention: CallingConvention.Cdecl)
    internal func GooPrepareWaylandVulkanFrame(window nint);
    @DllImport("SDL3", EntryPoint: "Goo_FinishWaylandVulkanFrame", CallingConvention: CallingConvention.Cdecl)
    internal func GooFinishWaylandVulkanFrame(window nint, committed uint8);
    @DllImport("SDL3", EntryPoint: "Goo_BeginWindowInteraction", CallingConvention: CallingConvention.Cdecl)
    internal func GooBeginWindowInteraction(window nint, edge int32) uint8;
  }
}
