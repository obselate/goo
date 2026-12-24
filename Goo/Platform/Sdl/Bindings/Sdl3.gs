package Goo

import System
import System.Runtime.InteropServices

@Flags
internal enum SDLInitFlags { Audio = 0x10; Video = 0x20; Events = 0x4000 }

@Flags
internal enum SDLWindowFlags {
  None = 0; Fullscreen = 0x1; Occluded = 0x4; Hidden = 0x8; Borderless = 0x10; Resizable = 0x20;
  Minimized = 0x40; Maximized = 0x80; HighPixelDensity = 0x2000; AlwaysOnTop = 0x10000; Tooltip = 0x40000;
  PopupMenu = 0x80000; Vulkan = 0x10000000; Metal = 0x20000000; Transparent = 0x40000000;
}

internal enum SDLHitTestResult {
  Normal = 0; Draggable = 1; ResizeTopleft = 2; ResizeTop = 3; ResizeTopright = 4;
  ResizeRight = 5; ResizeBottomright = 6; ResizeBottom = 7; ResizeBottomleft = 8; ResizeLeft = 9;
}

internal enum SDLScancode { Unknown = 0; Lctrl = 224 }
internal enum SDLAudioFormat { Unknown = 0; F32Le = 0x8120; F32Be = 0x9120 }
internal enum SDLEventAction { Addevent = 0; Peekevent = 1; Getevent = 2 }

internal enum SDLEventType {
  Quit = 256; Terminating = 257; LocaleChanged = 263; SystemThemeChanged = 264;
  DisplayFirst = 337; DisplayMoved = 340; DisplayDesktopModeChanged = 341;
  DisplayUsableBoundsChanged = 344; DisplayLast = 344; WindowFirst = 514; WindowShown = 514;
  WindowHidden = 515; WindowExposed = 516; WindowMoved = 517; WindowResized = 518;
  WindowPixelSizeChanged = 519; WindowMinimized = 521; WindowMaximized = 522;
  WindowRestored = 523; WindowMouseEnter = 524; WindowMouseLeave = 525;
  WindowFocusGained = 526; WindowFocusLost = 527; WindowCloseRequested = 528;
  WindowDisplayChanged = 531; WindowDisplayScaleChanged = 532; WindowSafeAreaChanged = 533;
  WindowOccluded = 534; WindowEnterFullscreen = 535; WindowLeaveFullscreen = 536;
  WindowLast = 538; KeyDown = 768; KeyUp = 769; TextEditing = 770; TextInput = 771;
  TextEditingCandidates = 775; MouseMotion = 1024; MouseButtonDown = 1025;
  MouseButtonUp = 1026; MouseWheel = 1027; FingerDown = 1792; FingerUp = 1793;
  FingerMotion = 1794; FingerCanceled = 1795; PinchBegin = 1808; PinchUpdate = 1809;
  PinchEnd = 1810; ClipboardUpdate = 2304; DropFile = 4096; DropText = 4097;
  DropBegin = 4098; DropComplete = 4099; DropPosition = 4100; PenProximityIn = 4864;
  PenProximityOut = 4865; PenDown = 4866; PenUp = 4867; PenButtonDown = 4868;
  PenButtonUp = 4869; PenMotion = 4870; PenAxis = 4871;
}

@StructLayout(LayoutKind.Sequential)
internal data struct SDLRect(X int32, Y int32, W int32, H int32) { }

@StructLayout(LayoutKind.Sequential)
internal struct SDLAudioSpec {
  internal var Format SDLAudioFormat
  internal var Channels int32
  internal var Freq int32
}

@StructLayout(LayoutKind.Sequential)
internal data struct SDLDisplayMode(DisplayID uint32, Format int32, W int32, H int32,
  PixelDensity float32, RefreshRate float32, RefreshRateNumerator int32,
  RefreshRateDenominator int32, Internal nint) { }

@StructLayout(LayoutKind.Sequential)
internal data struct SDLLocale(Language nint, Country nint) { }

@StructLayout(LayoutKind.Sequential)
internal data struct SDLWindowPtr(Handle nint) {
  internal prop IsNull bool { get -> Handle == nint(0) }
  shared { internal let Null SDLWindowPtr = SDLWindowPtr(nint(0)) }
}

@StructLayout(LayoutKind.Sequential)
internal data struct SDLAudioStreamPtr(Handle nint) {
  internal prop IsNull bool { get -> Handle == nint(0) }
  shared { internal let Null SDLAudioStreamPtr = SDLAudioStreamPtr(nint(0)) }
}

@StructLayout(LayoutKind.Sequential)
internal unsafe struct SDLAudioSpecPtr {
  internal let Handle *SDLAudioSpec
  internal init(handle *SDLAudioSpec) { Handle = handle }
  internal prop IsNull bool { get -> Handle == nil }
  shared { internal prop Null SDLAudioSpecPtr { get -> SDLAudioSpecPtr(nil) } }
}

@StructLayout(LayoutKind.Sequential)
internal unsafe struct SDLEventPtr {
  internal let Handle *SDLEvent
  internal init(handle *SDLEvent) { Handle = handle }
}

@StructLayout(LayoutKind.Sequential)
internal struct SDLWindowEvent {
  internal var Type SDLEventType
  internal var Reserved uint32
  internal var Timestamp uint64
  internal var WindowID uint32
  internal var Data1 int32
  internal var Data2 int32
}

@StructLayout(LayoutKind.Sequential)
internal struct SDLKeyboardEvent {
  internal var Type SDLEventType
  internal var Reserved uint32
  internal var Timestamp uint64
  internal var WindowID uint32
  internal var Which uint32
  internal var Scancode SDLScancode
  internal var Key int32
  internal var Mod uint16
  internal var Raw uint16
  internal var Down uint8
  internal var Repeat uint8
}

@StructLayout(LayoutKind.Sequential)
internal data struct SDLTextEditingEvent(Type SDLEventType, Reserved uint32, Timestamp uint64,
  WindowID uint32, Text nint, Start int32, Length int32) { }

@StructLayout(LayoutKind.Sequential)
internal data struct SDLTextEditingCandidatesEvent(Type SDLEventType, Reserved uint32, Timestamp uint64,
  WindowID uint32, Candidates nint, NumCandidates int32, SelectedCandidate int32, Horizontal uint8) { }

@StructLayout(LayoutKind.Sequential)
internal struct SDLMouseMotionEvent {
  internal var Type SDLEventType
  internal var Reserved uint32
  internal var Timestamp uint64
  internal var WindowID uint32
  internal var Which uint32
  internal var State uint32
  internal var X float32
  internal var Y float32
}

@StructLayout(LayoutKind.Sequential)
internal struct SDLMouseButtonEvent {
  internal var Type SDLEventType
  internal var Reserved uint32
  internal var Timestamp uint64
  internal var WindowID uint32
  internal var Which uint32
  internal var Button uint8
  internal var Down uint8
  internal var Clicks uint8
  internal var Padding uint8
  internal var X float32
  internal var Y float32
}

@StructLayout(LayoutKind.Sequential)
internal data struct SDLMouseWheelEvent(Type SDLEventType, Reserved uint32, Timestamp uint64,
  WindowID uint32, Which uint32, X float32, Y float32, Direction int32, MouseX float32, MouseY float32) { }

@StructLayout(LayoutKind.Sequential)
internal data struct SDLTouchFingerEvent(Type SDLEventType, Reserved uint32, Timestamp uint64,
  TouchID int64, FingerID int64, X float32, Y float32, Dx float32, Dy float32,
  Pressure float32, WindowID uint32) { }

@StructLayout(LayoutKind.Sequential)
internal data struct SDLPenEvent(Type SDLEventType, Reserved uint32, Timestamp uint64,
  WindowID uint32, Which uint32, PenState uint32, X float32, Y float32, Button uint8, Down uint8) { }

@StructLayout(LayoutKind.Sequential)
internal data struct SDLPenAxisEvent(Type SDLEventType, Reserved uint32, Timestamp uint64,
  WindowID uint32, Which uint32, PenState uint32, X float32, Y float32, Axis int32, Value float32) { }

@StructLayout(LayoutKind.Sequential)
internal unsafe struct SDLDropEvent {
  internal var Type SDLEventType
  internal var Reserved uint32
  internal var Timestamp uint64
  internal var WindowID uint32
  internal var X float32
  internal var Y float32
  internal var Source *uint8
  internal var Data *uint8
}

@StructLayout(LayoutKind.Explicit, Size: 128)
internal unsafe struct SDLEvent {
  @FieldOffset(0) internal var Type uint32
  @FieldOffset(0) internal var Window SDLWindowEvent
  @FieldOffset(0) internal var Key SDLKeyboardEvent
  @FieldOffset(0) internal var Edit SDLTextEditingEvent
  @FieldOffset(0) internal var EditCandidates SDLTextEditingCandidatesEvent
  @FieldOffset(0) internal var Motion SDLMouseMotionEvent
  @FieldOffset(0) internal var Button SDLMouseButtonEvent
  @FieldOffset(0) internal var Wheel SDLMouseWheelEvent
  @FieldOffset(0) internal var Tfinger SDLTouchFingerEvent
  @FieldOffset(0) internal var Pen SDLPenEvent
  @FieldOffset(0) internal var Paxis SDLPenAxisEvent
  @FieldOffset(0) internal var Drop SDLDropEvent
}

internal unsafe shared class SDL {
  internal const SDL_BUTTON_LEFT uint8 = uint8(1)
  internal const SDL_BUTTON_MIDDLE uint8 = uint8(2)
  internal const SDL_BUTTON_RIGHT uint8 = uint8(3)
  internal const SDL_BUTTON_X1 uint8 = uint8(4)
  internal const SDL_BUTTON_X2 uint8 = uint8(5)
  internal const SDL_KMOD_LCTRL uint16 = uint16(0x0040)

  @DllImport("SDL3") private func SDL_InitSubSystem(f uint32) uint8;
  @DllImport("SDL3", EntryPoint: "SDL_QuitSubSystem") internal func QuitSubSystem(f uint32);
  @DllImport("SDL3") internal func SDL_WasInit(f uint32) uint32;
  @DllImport("SDL3") internal func SDL_IsMainThread() uint8;
  @DllImport("SDL3")
  internal func SDL_SetAppMetadata(@MarshalAs(UnmanagedType.LPUTF8Str) n string,
    @MarshalAs(UnmanagedType.LPUTF8Str) v string, @MarshalAs(UnmanagedType.LPUTF8Str) id string) uint8;
  @DllImport("SDL3") private func SDL_GetError() nint;
  @DllImport("SDL3") internal func SDL_ClearError() uint8;
  @DllImport("SDL3", EntryPoint: "SDL_free") internal func Free(mem *void);
  @DllImport("SDL3") internal func SDL_Delay(ms uint32);
  @DllImport("SDL3") internal func SDL_GetEnvironment() nint;
  @DllImport("SDL3")
  internal func SDL_SetEnvironmentVariable(e nint, n string,
    @MarshalAs(UnmanagedType.LPUTF8Str) v string, ov uint8) uint8;
  @DllImport("SDL3") internal func SDL_RegisterApp(n string, s uint32, i nint) uint8;
  @DllImport("SDL3") internal func SDL_UnregisterApp();
  @DllImport("SDL3") internal func SDL_SetWindowsMessageHook(cb nint, d nint);

  internal func InitSubSystem(f uint32) bool -> SDL_InitSubSystem(f) != 0
  internal func GetErrorS() string -> Marshal.PtrToStringUTF8(SDL_GetError()) ?? ""
  internal func Free(m *uint32) -> Free(*void(m))

  @DllImport("SDL3") internal func SDL_GetHint(n string) *uint8;
  @DllImport("SDL3") internal func SDL_SetHint(n string, v string) uint8;
  @DllImport("SDL3") internal func SDL_SetHintWithPriority(n string, v string, p int32) uint8;
  @DllImport("SDL3") internal func SDL_ResetHint(n string) uint8;
  @DllImport("SDL3") internal func SDL_GetGlobalProperties() uint32;
  @DllImport("SDL3") internal func SDL_CreateProperties() uint32;
  @DllImport("SDL3") internal func SDL_DestroyProperties(p uint32);
  @DllImport("SDL3", EntryPoint: "SDL_GetPointerProperty")
  internal func GetPointerPropertyRaw(p uint32, n string, d nint) nint;
  @DllImport("SDL3") private func SDL_GetStringProperty(p uint32, n string, d nint) nint;
  @DllImport("SDL3") internal func SDL_GetNumberProperty(p uint32, n string, d int64) int64;
  @DllImport("SDL3") internal func SDL_SetPointerProperty(p uint32, n string, v nint) uint8;
  @DllImport("SDL3")
  internal func SDL_SetStringProperty(p uint32, n string, @MarshalAs(UnmanagedType.LPUTF8Str) v string) uint8;
  @DllImport("SDL3") private func SDL_SetNumberProperty(p uint32, n string, v int64) uint8;
  @DllImport("SDL3") internal func SDL_GetBooleanProperty(p uint32, n string, d uint8) uint8;
  @DllImport("SDL3") internal func SDL_SetBooleanProperty(p uint32, n string, v uint8) uint8;

  internal func GetStringPropertyS(p uint32, n string) string ->
    Marshal.PtrToStringUTF8(SDL_GetStringProperty(p, n, 0)) ?? ""
  internal func SetNumberProperty(p uint32, n string, v int64) bool -> SDL_SetNumberProperty(p, n, v) != 0

  @DllImport("SDL3") internal func SDL_GetCurrentVideoDriver() *uint8;
  @DllImport("SDL3") internal func SDL_GetSystemTheme() int32;
  @DllImport("SDL3") internal func SDL_GetPreferredLocales(ref c int32) **SDLLocale;
  @DllImport("SDL3") internal func SDL_GetDisplays(c *int32) *uint32;
  @DllImport("SDL3") internal func SDL_GetPrimaryDisplay() uint32;
  @DllImport("SDL3") internal func SDL_GetDisplayName(id uint32) *uint8;
  @DllImport("SDL3") internal func SDL_GetDisplayBounds(id uint32, r *SDLRect) uint8;
  @DllImport("SDL3") internal func SDL_GetDisplayUsableBounds(id uint32, r *SDLRect) uint8;
  @DllImport("SDL3") internal func SDL_GetDisplayContentScale(id uint32) float32;
  @DllImport("SDL3") internal func SDL_GetDisplayForRect(in r SDLRect) uint32;
  @DllImport("SDL3", EntryPoint: "SDL_GetDisplayForWindow")
  internal func GetDisplayForWindow(w SDLWindowPtr) uint32;
  @DllImport("SDL3") internal func SDL_GetCurrentDisplayMode(id uint32) *SDLDisplayMode;
  @DllImport("SDL3") internal func SDL_GetDesktopDisplayMode(id uint32) *SDLDisplayMode;

  @DllImport("SDL3") internal func SDL_CreateWindowWithProperties(p uint32) SDLWindowPtr;
  @DllImport("SDL3")
  internal func SDL_CreatePopupWindow(
    p SDLWindowPtr, x int32, y int32, w int32, h int32, f uint64) SDLWindowPtr;
  @DllImport("SDL3") internal func SDL_DestroyWindow(w SDLWindowPtr);
  @DllImport("SDL3", EntryPoint: "SDL_GetWindowID") internal func GetWindowID(w SDLWindowPtr) uint32;
  @DllImport("SDL3", EntryPoint: "SDL_GetWindowProperties")
  internal func GetWindowProperties(w SDLWindowPtr) uint32;
  @DllImport("SDL3", EntryPoint: "SDL_GetWindowProperties")
  internal func GetWindowPropertiesRaw(w nint) uint32;
  @DllImport("SDL3") internal func SDL_GetWindowFromID(id uint32) nint;
  @DllImport("SDL3", EntryPoint: "SDL_GetWindowFlags") internal func GetWindowFlags(w SDLWindowPtr) uint64;
  @DllImport("SDL3") internal func SDL_GetWindowDisplayScale(w SDLWindowPtr) float32;
  @DllImport("SDL3") internal func SDL_GetWindowPixelDensity(w SDLWindowPtr) float32;
  @DllImport("SDL3") internal func SDL_GetWindowPosition(w SDLWindowPtr, x *int32, y *int32) uint8;
  @DllImport("SDL3") internal func SDL_GetWindowSize(w SDLWindowPtr, x *int32, y *int32) uint8;
  @DllImport("SDL3") internal func SDL_GetWindowSizeInPixels(w SDLWindowPtr, x *int32, y *int32) uint8;
  @DllImport("SDL3")
  internal func SDL_GetWindowBordersSize(w SDLWindowPtr, t *int32, l *int32, b *int32, r *int32) uint8;
  @DllImport("SDL3") internal func SDL_GetWindowSafeArea(w SDLWindowPtr, ref r SDLRect) uint8;
  @DllImport("SDL3")
  internal func SDL_SetWindowTitle(w SDLWindowPtr, @MarshalAs(UnmanagedType.LPUTF8Str) t string) uint8;
  @DllImport("SDL3") internal func SDL_SetWindowIcon(w SDLWindowPtr, icon nint) uint8;
  @DllImport("SDL3") internal func SDL_SetWindowPosition(w SDLWindowPtr, x int32, y int32) uint8;
  @DllImport("SDL3") internal func SDL_SetWindowSize(w SDLWindowPtr, x int32, y int32) uint8;
  @DllImport("SDL3") internal func SDL_SetWindowMinimumSize(w SDLWindowPtr, x int32, y int32) uint8;
  @DllImport("SDL3") internal func SDL_SetWindowMaximumSize(w SDLWindowPtr, x int32, y int32) uint8;
  @DllImport("SDL3") internal func SDL_SetWindowBordered(w SDLWindowPtr, v uint8) uint8;
  @DllImport("SDL3") internal func SDL_SetWindowResizable(w SDLWindowPtr, v uint8) uint8;
  @DllImport("SDL3") internal func SDL_SetWindowAlwaysOnTop(w SDLWindowPtr, v uint8) uint8;
  @DllImport("SDL3") internal func SDL_SetWindowFocusable(w SDLWindowPtr, v uint8) uint8;
  @DllImport("SDL3") internal func SDL_SetWindowFullscreen(w SDLWindowPtr, v uint8) uint8;
  @DllImport("SDL3") internal func SDL_SetWindowParent(w SDLWindowPtr, p SDLWindowPtr) uint8;
  @DllImport("SDL3") internal func SDL_SetWindowModal(w SDLWindowPtr, v uint8) uint8;
  @DllImport("SDL3") internal func SDL_ShowWindow(w SDLWindowPtr) uint8;
  @DllImport("SDL3") internal func SDL_HideWindow(w SDLWindowPtr) uint8;
  @DllImport("SDL3") internal func SDL_RaiseWindow(w SDLWindowPtr) uint8;
  @DllImport("SDL3") internal func SDL_FlashWindow(w SDLWindowPtr, operation int32) uint8;
  @DllImport("SDL3") internal func SDL_SetWindowProgressState(w SDLWindowPtr, state int32) uint8;
  @DllImport("SDL3") internal func SDL_SetWindowProgressValue(w SDLWindowPtr, value float32) uint8;
  @DllImport("SDL3") internal func SDL_MaximizeWindow(w SDLWindowPtr) uint8;
  @DllImport("SDL3") internal func SDL_MinimizeWindow(w SDLWindowPtr) uint8;
  @DllImport("SDL3") internal func SDL_RestoreWindow(w SDLWindowPtr) uint8;
  @DllImport("SDL3") private func SDL_SyncWindow(w SDLWindowPtr) uint8;
  @DllImport("SDL3") internal func SDL_ShowWindowSystemMenu(w SDLWindowPtr, x int32, y int32) uint8;
  @DllImport("SDL3") internal func SDL_SetWindowHitTest(w nint, cb nint, d nint) uint8;
  internal func SyncWindow(w SDLWindowPtr) bool -> SDL_SyncWindow(w) != 0

  @DllImport("SDL3")
  internal func SDL_CreateSurfaceFrom(w int32, h int32, fmt int32, px nint, pitch int32) nint;
  @DllImport("SDL3") internal func SDL_DestroySurface(s nint);

  @DllImport("SDL3") internal func SDL_PumpEvents();
  @DllImport("SDL3") private func SDL_PeepEvents(e *SDLEvent, n int32, a int32, lo uint32, hi uint32) int32;
  @DllImport("SDL3") internal func SDL_AddEventWatch(cb nint, d nint) uint8;
  @DllImport("SDL3") internal func SDL_RemoveEventWatch(cb nint, d nint);
  @DllImport("SDL3") internal func SDL_PollEvent(e *SDLEvent) uint8;
  @DllImport("SDL3") private func SDL_WaitEventTimeout(e *SDLEvent, ms int32) uint8;
  @DllImport("SDL3") private func SDL_PushEvent(e *SDLEvent) uint8;
  @DllImport("SDL3", EntryPoint: "SDL_PushEvent") private func _pushRef(ref e SDLEvent) uint8;
  @DllImport("SDL3") internal func SDL_RegisterEvents(n int32) uint32;

  internal func PeepEvents(e *SDLEvent, n int32, a SDLEventAction, lo uint32, hi uint32) int32 ->
    SDL_PeepEvents(e, n, int32(a), lo, hi)
  internal func PeepEvents(e SDLEventPtr, n int32, a SDLEventAction, lo uint32, hi uint32) int32 ->
    SDL_PeepEvents(e.Handle, n, int32(a), lo, hi)
  internal func WaitEventTimeout(e *SDLEvent, ms int32) bool -> SDL_WaitEventTimeout(e, ms) != 0
  internal func PushEvent(e *SDLEvent) bool -> SDL_PushEvent(e) != 0
  internal func PushEvent(ref e SDLEvent) bool -> _pushRef(ref e) != 0

  @DllImport("SDL3") internal func SDL_GetKeyboardFocus() SDLWindowPtr;
  @DllImport("SDL3", EntryPoint: "SDL_GetModState") internal func GetModState() uint16;
  @DllImport("SDL3", EntryPoint: "SDL_SetModState") internal func SetModState(m uint16);
  @DllImport("SDL3") internal func SDL_StartTextInput(w SDLWindowPtr) uint8;
  @DllImport("SDL3") internal func SDL_StopTextInput(w SDLWindowPtr) uint8;
  @DllImport("SDL3") internal func SDL_SetTextInputArea(w SDLWindowPtr, r *SDLRect, c int32) uint8;
  @DllImport("SDL3") internal func SDL_GetMouseFocus() SDLWindowPtr;
  @DllImport("SDL3") internal func SDL_GetMouseState(x *float32, y *float32) uint32;
  @DllImport("SDL3") internal func SDL_CaptureMouse(v uint8) uint8;
  @DllImport("SDL3") internal func SDL_CreateSystemCursor(id int32) nint;
  @DllImport("SDL3") internal func SDL_GetDefaultCursor() nint;
  @DllImport("SDL3") internal func SDL_SetCursor(c nint) uint8;
  @DllImport("SDL3") internal func SDL_DestroyCursor(c nint);

  @DllImport("SDL3") internal func SDL_GetClipboardText() *uint8;
  @DllImport("SDL3") internal func SDL_SetClipboardText(@MarshalAs(UnmanagedType.LPUTF8Str) t string) uint8;
  @DllImport("SDL3") internal func SDL_ClearClipboardData() uint8;
  @DllImport("SDL3")
  internal func SDL_GetClipboardData(@MarshalAs(UnmanagedType.LPUTF8Str) m string, s *nuint) *void;
  @DllImport("SDL3") internal func SDL_GetClipboardMimeTypes(n *nuint) **uint8;
  @DllImport("SDL3") internal func SDL_SetClipboardData(cb nint, cl nint, d nint, t nint, c nuint) uint8;
  @DllImport("SDL3") internal func SDL_ShowFileDialogWithProperties(k int32, cb nint, d nint, p uint32);
  @DllImport("SDL3") internal func SDL_ShowMessageBox(ref d SdlMessageBoxData, out s int32) uint8;

  @DllImport("SDL3") internal func SDL_Vulkan_LoadLibrary(p *uint8) uint8;
  @DllImport("SDL3") internal func SDL_Vulkan_UnloadLibrary();
  @DllImport("SDL3") internal func SDL_Vulkan_GetInstanceExtensions(c *uint32) **uint8;
  @DllImport("SDL3") internal func SDL_Vulkan_GetVkGetInstanceProcAddr() nint;
  @DllImport("SDL3")
  internal func SDL_Vulkan_CreateSurface(w SDLWindowPtr, i VkInstance, a *VkAllocationCallbacks,
    s *VkSurfaceKHR) uint8;
  @DllImport("SDL3")
  internal func SDL_Vulkan_DestroySurface(i VkInstance, s VkSurfaceKHR, a *VkAllocationCallbacks);

  @DllImport("SDL3", EntryPoint: "SDL_GetAudioPlaybackDevices")
  internal func GetAudioPlaybackDevices(c *int32) *uint32;
  @DllImport("SDL3") private func SDL_GetAudioDeviceName(id uint32) nint;
  @DllImport("SDL3", EntryPoint: "SDL_OpenAudioDevice")
  internal func OpenAudioDevice(id uint32, s SDLAudioSpecPtr) uint32;
  @DllImport("SDL3", EntryPoint: "SDL_CloseAudioDevice") internal func CloseAudioDevice(id uint32);
  @DllImport("SDL3") private func SDL_ResumeAudioDevice(id uint32) uint8;
  @DllImport("SDL3", EntryPoint: "SDL_CreateAudioStream")
  internal func CreateAudioStream(in s SDLAudioSpec, d SDLAudioSpecPtr) SDLAudioStreamPtr;
  @DllImport("SDL3", EntryPoint: "SDL_DestroyAudioStream")
  internal func DestroyAudioStream(s SDLAudioStreamPtr);
  @DllImport("SDL3") private func SDL_BindAudioStream(id uint32, s SDLAudioStreamPtr) uint8;
  @DllImport("SDL3", EntryPoint: "SDL_UnbindAudioStream")
  internal func UnbindAudioStream(s SDLAudioStreamPtr);
  @DllImport("SDL3") private func SDL_LockAudioStream(s SDLAudioStreamPtr) uint8;
  @DllImport("SDL3") private func SDL_UnlockAudioStream(s SDLAudioStreamPtr) uint8;
  @DllImport("SDL3") private func SDL_SetAudioStreamGain(s SDLAudioStreamPtr, g float32) uint8;
  @DllImport("SDL3") private func SDL_PutAudioStreamData(s SDLAudioStreamPtr, b nint, l int32) uint8;
  @DllImport("SDL3") private func SDL_FlushAudioStream(s SDLAudioStreamPtr) uint8;
  @DllImport("SDL3", EntryPoint: "SDL_GetAudioStreamQueued")
  internal func GetAudioStreamQueued(s SDLAudioStreamPtr) int32;
  @DllImport("SDL3", EntryPoint: "SDL_GetAudioStreamAvailable")
  internal func GetAudioStreamAvailable(s SDLAudioStreamPtr) int32;

  internal func GetAudioDeviceNameS(id uint32) string ->
    Marshal.PtrToStringUTF8(SDL_GetAudioDeviceName(id)) ?? ""
  internal func ResumeAudioDevice(id uint32) bool -> SDL_ResumeAudioDevice(id) != 0
  internal func BindAudioStream(id uint32, s SDLAudioStreamPtr) bool -> SDL_BindAudioStream(id, s) != 0
  internal func LockAudioStream(s SDLAudioStreamPtr) bool -> SDL_LockAudioStream(s) != 0
  internal func UnlockAudioStream(s SDLAudioStreamPtr) bool -> SDL_UnlockAudioStream(s) != 0
  internal func SetAudioStreamGain(s SDLAudioStreamPtr, g float32) bool -> SDL_SetAudioStreamGain(s, g) != 0
  internal func PutAudioStreamData(s SDLAudioStreamPtr, b nint, l int32) bool ->
    SDL_PutAudioStreamData(s, b, l) != 0
  internal func FlushAudioStream(s SDLAudioStreamPtr) bool -> SDL_FlushAudioStream(s) != 0

  @DllImport("SDL3") internal func Goo_GetDataTransferCapabilities(w nint) uint32;
  @DllImport("SDL3")
  internal func Goo_StartDataDrag(w nint, t nint, c uint32, e uint32, o nint, s nint, f nint, d nint) int32;
  @DllImport("SDL3") internal func Goo_CancelDataDrag(w nint);
  @DllImport("SDL3") internal func Goo_SetDataDropCallback(w nint, cb nint, d nint, t nint, c uint32) uint8;
  @DllImport("SDL3") internal func Goo_ReceiveDataDrop(w nint, tok uint64, ct nint) int32;
  @DllImport("SDL3") internal func Goo_FinishDataDrop(w nint, tok uint64, e uint32);
  @DllImport("SDL3")
  internal func Goo_ConfigurePopup(p nint, pop nint, ts uint64, x int32, y int32, w int32, h int32,
    pl int32) uint8;
  @DllImport("SDL3") internal func Goo_SetWindowResizeBorder(w nint, s int32) uint8;
  @DllImport("SDL3") internal func Goo_WaylandVulkanGeometryVersion(w nint) uint64;
  @DllImport("SDL3") internal func Goo_WaylandVulkanFrameReady(w nint) uint8;
  @DllImport("SDL3") internal func Goo_PrepareWaylandVulkanFrame(w nint);
  @DllImport("SDL3") internal func Goo_FinishWaylandVulkanFrame(w nint, c uint8);
  @DllImport("SDL3") internal func Goo_BeginWindowInteraction(w nint, e int32) uint8;
}
