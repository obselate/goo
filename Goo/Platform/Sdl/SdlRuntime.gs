package Goo

import System
import System.Collections.Generic
import System.IO
import System.Linq
import System.Runtime.ExceptionServices
import System.Runtime.InteropServices
import System.Threading
import System.Runtime.CompilerServices

internal class SdlEventRouter {
  private let handlers Dictionary[uint32, Action[SDLEvent]] =
  Dictionary[uint32, Action[SDLEvent]]()
  private let liveExposedHandlers Dictionary[uint32, Action[uint64]] =
  Dictionary[uint32, Action[uint64]]()
  private var snapshot []?Action[SDLEvent]

  internal func Register(windowId uint32, handler Action[SDLEvent], liveExposed Action[uint64]? = nil) {
    handlers[windowId] = handler
    snapshot = nil
    if let expose = liveExposed { liveExposedHandlers[windowId] = expose }
  }

  internal func Unregister(windowId uint32) {
    handlers.Remove(windowId)
    liveExposedHandlers.Remove(windowId)
    snapshot = nil
  }

  internal func NotifyLiveExposed(windowId uint32, timestamp uint64) bool {
    if liveExposedHandlers.TryGetValue(windowId, out var handler) {
      handler(timestamp)
      return true
    }
    return false
  }

  internal func Route(windowId uint32, nativeEvent SDLEvent) {
    if handlers.TryGetValue(windowId, out var handler) {
      handler(nativeEvent)
    }
  }

  internal func RouteAll(nativeEvent SDLEvent) {
    var cached = snapshot
    if cached == nil {
      cached = handlers.Values.ToArray()
      snapshot = cached
    }
    for handler in cached {
      handler(nativeEvent)
    }
  }
}

@UnmanagedFunctionPointer(CallingConvention.Cdecl)
internal delegate SdlLiveEventWatch(userData nint, nativeEvent nint) uint8;

internal unsafe partial class SdlRuntime {
  shared {
    @DllImport("libdl.so.2", EntryPoint: "dlopen", CallingConvention: CallingConvention.Cdecl)
    private func OpenMainModule(path nint, flags int32) nint;
    private var sdlLibraryHandle nint
    private let libraryConfigured bool = ConfigureLibrary()
    private let requiredSubsystems uint32 = uint32(SDLInitFlags.Video | SDLInitFlags.Events)
    private let sync object = Object()
    private let events SdlEventRouter = SdlEventRouter()
    private let liveWatchCallback SdlLiveEventWatch = WatchLiveWindowEvent
    private let liveWatchAddress nint = Marshal.GetFunctionPointerForDelegate(liveWatchCallback)
    private var mainThreadId int32
    private var references int32
    private var wakeEventType uint32
    private var wakePending int32
    private var eventModifierMask uint16
    private var inEventPump bool
    private var inLiveWatch bool
    private var liveWatchInstalled bool
    private var pendingCallbackException Exception?
    private let cursors []SDLCursorPtr = [int32(Cursor.ResizeWest) + 1]SDLCursorPtr
    private var currentCursor Cursor = Cursor.Default
    private var applicationConfigured bool
    private var videoDriver string = ""
    private var isWayland bool

    internal prop ReferenceCountsForTest (int32, int32) {
      get { lock sync { return (references, vulkanReferenceCount) } }
    }

    internal func CurrentVideoDriver() string -> Marshal.PtrToStringUTF8(nint(SDL.GetCurrentVideoDriver())) ?? ""

    internal func GetHint(name string) string? -> Marshal.PtrToStringUTF8(nint(SDL.GetHint(name)))

    internal func GetDisplayName(id uint32) string -> Marshal.PtrToStringUTF8(nint(SDL.GetDisplayName(id))) ?? ""

    internal func WaylandDisplay() nint ->
      nint(SDL.GetPointerProperty(SDL.GetGlobalProperties(), "SDL.video.wayland.wl_display", nil))

    internal func HasWaylandDisplayError() bool {
      if !OperatingSystem.IsLinux() || !IsWayland { return false }
      let display = WaylandDisplay()
      if display == nint(0) { return false }
      try { return WaylandBackdrop.wl_display_get_error(display) != 0 }
      catch (_ DllNotFoundException) { return false }
      catch (_ EntryPointNotFoundException) { return false }
    }

    internal prop VideoDriver string {
      get -> videoDriver != "" ? videoDriver : CurrentVideoDriver()
    }

    internal prop IsWayland bool {
      get -> videoDriver != "" ? isWayland : String.Equals(CurrentVideoDriver(), "wayland",
        StringComparison.OrdinalIgnoreCase)
    }

    internal func EnsureLibrary() {
      if !libraryConfigured { throw InvalidOperationException("Goo could not configure SDL3 symbols.") }
    }

    private func ConfigureLibrary() bool {
      if OperatingSystem.IsLinux() && !RuntimeFeature.IsDynamicCodeSupported {
        let handle = OpenMainModule(nint(0), 2)
        if handle == nint(0) {
          throw InvalidOperationException("Goo could not access the static SDL3 symbols.")
        }
        if NativeLibrary.TryGetExport(handle, "SDL_IsMainThread", out var symbol) && symbol != nint(0) {
          return true
        }
      }
      if !OperatingSystem.IsAndroid() {
        GooNativeResolver.EnsureRegistered()
        sdlLibraryHandle = GooNativeResolver.LoadRequiredSdl()
      }
      return true
    }

    internal func RegisterDllImportResolver(target System.Reflection.Assembly) {
      let _ = libraryConfigured
      if sdlLibraryHandle == nint(0) { return }
      GooNativeResolver.RegisterSdlResolver(target)
    }

    internal func ApplyApplicationIdentity(name string, version string, identifier string) {
      lock (sync) {
        if applicationConfigured { return }
        if SDL.WasInit(0u) != 0u {
          throw InvalidOperationException(
            "Goo application metadata must be configured before SDL initialization.")
        }
        if !SDL.SetAppMetadata(name, version, identifier) {
          throw InvalidOperationException("SDL_SetAppMetadata failed: " + SDL.GetErrorS())
        }
        applicationConfigured = true
      }
    }

    internal func Register(windowId uint32, handler Action[SDLEvent], liveExposed Action[uint64]? = nil) {
      RequireMainThread("SDL event registration")
      events.Register(windowId, handler, liveExposed)
    }

    internal func Unregister(windowId uint32) {
      RequireMainThread("SDL event unregistration")
      events.Unregister(windowId)
    }

    internal func PollEvents() {
      PumpEvents(Int32.MaxValue)
    }

    internal prop EventModifierMask uint16{ get -> eventModifierMask }
    internal prop InEventPump bool{ get -> inEventPump }
    internal prop InLiveWatch bool{ get -> inLiveWatch }

    internal func CaptureCallbackException(error Exception) {
      pendingCallbackException ??= error
    }

    private func RethrowCallbackExceptionIfNeeded() {
      if let error = pendingCallbackException {
        pendingCallbackException = nil
        ExceptionDispatchInfo.Capture(error).Throw()
      }
    }

    private func WatchLiveWindowEvent(userData nint, nativeEvent nint) uint8 {
      if nativeEvent != nint(0) && SDL.IsMainThread() {
        let common = Marshal.PtrToStructure[SDLCommonEvent](nativeEvent)
        let eventType = SDLEventType(common.Type)
        if OperatingSystem.IsMacOS() && eventType == SDLEventType.MouseWheel {
          let tag = MacWheelPrecision.DetectCurrentEvent()
          if tag != 0u {
            let wheel = Marshal.PtrToStructure[SDLMouseWheelEvent](nativeEvent)
            MacWheelPrecision.Record(wheel.Timestamp, wheel.WindowID, tag)
          }
          return uint8(1)
        }
        if inEventPump && !inLiveWatch && Window.IsSchedulerRunning {
          if eventType == SDLEventType.WindowExposed {
            let windowEvent = Marshal.PtrToStructure[SDLWindowEvent](nativeEvent)
            inLiveWatch = true
            try {
              if windowEvent.Data1 == 1 {
                Window.ServiceLiveHeartbeat()
              } else if events.NotifyLiveExposed(windowEvent.WindowID, windowEvent.Timestamp) {
                Window.ServiceLiveResize()
              }
            } catch (error Exception) { CaptureCallbackException(error) }
            finally { inLiveWatch = false }
          } else if eventType == SDLEventType.WindowResized || eventType == SDLEventType.WindowPixelSizeChanged {
            inLiveWatch = true
            try { Window.ServiceLiveResize() }
            catch (error Exception) { CaptureCallbackException(error) }
            finally { inLiveWatch = false }
          }
        }
      }
      return uint8(1)
    }

    internal func PumpEvents(maxEvents int32) int32 {
      RequireMainThread("SDL event polling")
      if maxEvents <= 0 {
        return 0
      }
      var nativeEvent SDLEvent = SDLEvent{}
      var processed int32
      while processed < maxEvents {
        let previous = inEventPump
        inEventPump = true
        var polled bool
        try { polled = SDL.PollEvent(&nativeEvent) }
        finally { inEventPump = previous }
        RethrowCallbackExceptionIfNeeded()
        if !polled { break }
        DispatchOne(nativeEvent)
        processed = processed + 1
      }
      return processed
    }

    internal func WaitEvents(timeoutMs int32) {
      WaitEventsBounded(timeoutMs, Int32.MaxValue)
    }

    internal func WaitEventsBounded(timeoutMs int32, maxEvents int32) int32 {
      RequireMainThread("SDL event waiting")
      if timeoutMs < 0 {
        throw ArgumentOutOfRangeException("timeoutMs")
      }
      if maxEvents <= 0 {
        return 0
      }
      var nativeEvent SDLEvent = SDLEvent{}
      var processed int32
      let previous = inEventPump
      inEventPump = true
      var waited bool
      try { waited = SDL.WaitEventTimeout(&nativeEvent, timeoutMs) }
      finally { inEventPump = previous }
      RethrowCallbackExceptionIfNeeded()
      if waited {
        DispatchOne(nativeEvent)
        processed = 1
        if processed < maxEvents {
          processed = processed + PumpEvents(maxEvents - processed)
        }
      }
      return processed
    }

    internal func Wake() {
      lock (sync) {
        if references == 0 {
          return
        }
        if Interlocked.Exchange(ref wakePending, int32(1)) != 0 { return }
        var wakeEvent = SDLEvent{ Type: wakeEventType }
        let added = SDL.PeepEvents(&wakeEvent, 1, SDLEventAction.Addevent, 0u, 0u)
        if added != 1 {
          Interlocked.Exchange(ref wakePending, int32(0))
        }
      }
    }

    internal func SetCursor(value Cursor) {
      RequireMainThread("SDL cursor mutation")
      if int32(value) < int32(Cursor.Default) ||
      int32(value) > int32(Cursor.ResizeWest) {
        throw ArgumentOutOfRangeException("value")
      }
      if value == currentCursor {
        return
      }

      var cursor SDLCursorPtr
      if value == Cursor.Default {
        cursor = SDL.GetDefaultCursor()
      } else {
        cursor = cursors[int32(value)]
        if cursor.IsNull {
          cursor = SDL.CreateSystemCursor(MapSystemCursor(value))
          if cursor.IsNull {
            throw InvalidOperationException("SDL_CreateSystemCursor failed: " + SDL.GetErrorS())
          }
          cursors[int32(value)] = cursor
        }
      }
      if !SDL.SetCursor(cursor) {
        throw InvalidOperationException("SDL_SetCursor failed: " + SDL.GetErrorS())
      }
      currentCursor = value
    }

    internal func MapSystemCursor(value Cursor) SDLSystemCursor -> switch value {
      case Cursor.Default: SDLSystemCursor.Default
      case Cursor.Pointer: SDLSystemCursor.Pointer
      case Cursor.Text: SDLSystemCursor.Text
      case Cursor.Crosshair: SDLSystemCursor.Crosshair
      case Cursor.Move: SDLSystemCursor.Move
      case Cursor.NotAllowed: SDLSystemCursor.NotAllowed
      case Cursor.Wait: SDLSystemCursor.Wait
      case Cursor.Progress: SDLSystemCursor.Progress
      case Cursor.ResizeHorizontal: SDLSystemCursor.EwResize
      case Cursor.ResizeVertical: SDLSystemCursor.NsResize
      case Cursor.ResizeNorthwestSoutheast: SDLSystemCursor.NwseResize
      case Cursor.ResizeNortheastSouthwest: SDLSystemCursor.NeswResize
      case Cursor.ResizeNorthwest: SDLSystemCursor.NwResize
      case Cursor.ResizeNorth: SDLSystemCursor.NResize
      case Cursor.ResizeNortheast: SDLSystemCursor.NeResize
      case Cursor.ResizeEast: SDLSystemCursor.EResize
      case Cursor.ResizeSoutheast: SDLSystemCursor.SeResize
      case Cursor.ResizeSouth: SDLSystemCursor.SResize
      case Cursor.ResizeSouthwest: SDLSystemCursor.SwResize
      case Cursor.ResizeWest: SDLSystemCursor.WResize
      case _: throw ArgumentOutOfRangeException("value")
    }

    internal func Acquire() {
      lock (sync) {
        RequireMainThreadLocked("Window.Open")
        if references == 0 {
          Application.ApplyNativeIdentity()
          let requiresWayland = OperatingSystem.IsLinux()
          if requiresWayland && !SDL.SetHintWithPriority(
            SDL.SDL_HINT_VIDEO_DRIVER, "wayland", SDLHintPriority.Override) {
              throw PlatformNotSupportedException(
                "Goo requires native Wayland on Linux, but SDL rejected the Wayland video driver selection. Log in to a native Wayland session. X11 and XWayland are not supported.")
            }
          SDL.SetHint(SDL.SDL_HINT_MOUSE_FOCUS_CLICKTHROUGH, "1")
          SDL.SetHint(SDL.SDL_HINT_QUIT_ON_LAST_WINDOW_CLOSE, "0")
          if OperatingSystem.IsMacOS() {
            SDL.SetHint(SDL.SDL_HINT_MAC_SCROLL_MOMENTUM, "1")
          }
          let registerWindowsClass = OperatingSystem.IsWindows()
          if registerWindowsClass && !SDL.RegisterApp("SDL_app", 0x1000u, nint(0)) {
            throw InvalidOperationException("SDL_RegisterApp failed: " + SDL.GetErrorS())
          }
          var initialized bool
          try { initialized = SDL.InitSubSystem(requiredSubsystems) }
          finally { if registerWindowsClass { SDL.UnregisterApp() } }
          if !initialized {
            if requiresWayland {
              throw PlatformNotSupportedException(
                "Goo requires native Wayland on Linux. SDL could not initialize the Wayland video driver: " +
                SDL.GetErrorS() + ". Log in to a native Wayland session. X11 and XWayland are not supported.")
            }
            throw InvalidOperationException("SDL_InitSubSystem failed: " + SDL.GetErrorS())
          }
          RequireMainThreadLocked("Window.Open")
          if mainThreadId == 0 {
            mainThreadId = Environment.CurrentManagedThreadId
          }
          let driver = CurrentVideoDriver()
          videoDriver = driver
          isWayland = String.Equals(driver, "wayland", StringComparison.OrdinalIgnoreCase)
          if requiresWayland && !isWayland {
            videoDriver = ""
            isWayland = false
            SDL.QuitSubSystem(requiredSubsystems)
            throw PlatformNotSupportedException(
              "Goo requires native Wayland on Linux, but SDL initialized '" + driver + "'. Log in to a native Wayland session. X11 and XWayland are not supported.")
          }
          wakeEventType = SDL.RegisterEvents(1)
          if wakeEventType == 0u || wakeEventType == uint32.MaxValue {
            SDL.QuitSubSystem(requiredSubsystems)
            throw InvalidOperationException("SDL_RegisterEvents failed to allocate a wake event type.")
          }
          eventModifierMask = SDL.GetModState()
          Interlocked.Exchange(ref wakePending, int32(0))
          if (OperatingSystem.IsWindows() || OperatingSystem.IsMacOS()) && !liveWatchInstalled {
            liveWatchInstalled = SDL.AddEventWatch(liveWatchAddress, nint(0))
          }
        }
        references++
      }
    }

    internal func Release() {
      lock (sync) {
        RequireMainThreadLocked("SDL subsystem release")
        if references == 0 {
          return
        }
        references--
        if references == 0 {
          if liveWatchInstalled {
            SDL.RemoveEventWatch(liveWatchAddress, nint(0))
            liveWatchInstalled = false
          }
          eventModifierMask = uint16(0)
          SDL.SetCursor(SDL.GetDefaultCursor())
          for cursor in cursors {
            if !cursor.IsNull {
              SDL.DestroyCursor(cursor)
            }
          }
          Array.Clear(cursors)
          currentCursor = Cursor.Default
          SdlApplicationActivation.Reset()
          videoDriver = ""
          isWayland = false
          SDL.QuitSubSystem(requiredSubsystems)
        }
      }
    }

    internal func RequireMainThread(operation string, prefix string = "") {
      RequireMainThreadLocked(operation, prefix)
    }

    private func RequireMainThreadLocked(operation string, prefix string = "") {
      if !libraryConfigured {
        throw InvalidOperationException("Goo could not configure SDL3 symbols.")
      }
      let currentThreadId = Environment.CurrentManagedThreadId
      let expectedThreadId = Volatile.Read(in mainThreadId)
      if expectedThreadId != 0 && currentThreadId != expectedThreadId {
        let operationText = prefix.Length == 0 ? operation : String.Concat(prefix, operation)
        throw InvalidOperationException(
          operationText + " must run on Goo's main UI thread " + expectedThreadId.ToString() +
          "; the current managed thread is " + currentThreadId.ToString() + ".")
      }
      if !SDL.IsMainThread() {
        let operationText = prefix.Length == 0 ? operation : String.Concat(prefix, operation)
        throw InvalidOperationException(
          operationText + " must run on SDL's main thread; the current managed thread is " +
          currentThreadId.ToString() + ".")
      }
    }

    internal func DispatchOne(nativeEvent SDLEvent) {
      if nativeEvent.Type == wakeEventType { Interlocked.Exchange(ref wakePending, int32(0)) }
      let previousTimestamp = PopupInputContext.Timestamp
      PopupInputContext.Timestamp = nativeEvent.Common.Timestamp
      try { DispatchNativeEvent(nativeEvent) }
      finally { PopupInputContext.Timestamp = previousTimestamp }
    }

    private func DispatchNativeEvent(nativeEvent SDLEvent) {
      let eventType = SDLEventType(nativeEvent.Type)
      if nativeEvent.Drop.WindowID == 0u && (eventType == SDLEventType.DropBegin
          || eventType == SDLEventType.DropFile || eventType == SDLEventType.DropComplete) {
        SdlApplicationActivation.Receive(eventType, nint(nativeEvent.Drop.Data))
        return
      }
      if eventType == SDLEventType.KeyDown || eventType == SDLEventType.KeyUp {
        eventModifierMask = nativeEvent.Key.Mod
      } else if eventType == SDLEventType.WindowFocusGained {
        eventModifierMask = SDL.GetModState()
      } else if eventType == SDLEventType.WindowFocusLost {
        eventModifierMask = uint16(0)
      }
      if eventType == SDLEventType.Quit || eventType == SDLEventType.Terminating
        || eventType == SDLEventType.SystemThemeChanged || eventType == SDLEventType.LocaleChanged {
        events.RouteAll(nativeEvent)
      } else if eventType >= SDLEventType.DisplayFirst &&
      eventType <= SDLEventType.DisplayLast{
        events.RouteAll(nativeEvent)
      } else if eventType == SDLEventType.PenProximityOut && nativeEvent.Pproximity.WindowID == 0u {
        events.RouteAll(nativeEvent)
      } else if TryGetWindowId(nativeEvent, out var windowId) {
        events.Route(windowId, nativeEvent)
      }
    }

    private func TryGetWindowId(nativeEvent SDLEvent, out windowId uint32) bool {
      let eventType = SDLEventType(nativeEvent.Type)
      if eventType >= SDLEventType.WindowFirst && eventType <= SDLEventType.WindowLast {
        windowId = nativeEvent.Window.WindowID
        return windowId != 0u
      }
      if eventType == SDLEventType.MouseMotion {
        windowId = nativeEvent.Motion.WindowID
      } else if eventType == SDLEventType.MouseButtonDown || eventType == SDLEventType.MouseButtonUp {
        windowId = nativeEvent.Button.WindowID
      } else if eventType == SDLEventType.MouseWheel {
        windowId = nativeEvent.Wheel.WindowID
      } else if SdlPinchEventNative.Matches(nativeEvent.Type) {
        windowId = SdlPinchEventNative.WindowIdFor(nativeEvent)
      } else if eventType == SDLEventType.FingerDown || eventType == SDLEventType.FingerMotion ||
      eventType == SDLEventType.FingerUp || eventType == SDLEventType.FingerCanceled{
        windowId = nativeEvent.Tfinger.WindowID
      } else if eventType == SDLEventType.PenDown || eventType == SDLEventType.PenUp {
        windowId = nativeEvent.Ptouch.WindowID
      } else if eventType == SDLEventType.PenMotion {
        windowId = nativeEvent.Pmotion.WindowID
      } else if eventType == SDLEventType.PenAxis {
        windowId = nativeEvent.Paxis.WindowID
      } else if eventType == SDLEventType.PenButtonDown || eventType == SDLEventType.PenButtonUp {
        windowId = nativeEvent.Pbutton.WindowID
      } else if eventType == SDLEventType.PenProximityIn || eventType == SDLEventType.PenProximityOut {
        windowId = nativeEvent.Pproximity.WindowID
      } else if eventType == SDLEventType.KeyDown || eventType == SDLEventType.KeyUp {
        windowId = nativeEvent.Key.WindowID
      } else if eventType == SDLEventType.TextInput {
        windowId = nativeEvent.Text.WindowID
      } else if eventType == SDLEventType.TextEditing {
        windowId = nativeEvent.Edit.WindowID
      } else if eventType == SDLEventType.TextEditingCandidates {
        windowId = nativeEvent.EditCandidates.WindowID
      } else if eventType >= SDLEventType.DropFile && eventType <= SDLEventType.DropPosition {
        windowId = nativeEvent.Drop.WindowID
      } else {
        windowId = 0u
      }
      return windowId != 0u
    }
  }
}
