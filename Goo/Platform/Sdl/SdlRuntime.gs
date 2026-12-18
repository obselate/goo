package Goo

import System
import System.Collections.Generic
import System.Diagnostics
import System.IO
import System.Linq
import System.Reflection
import System.Runtime.CompilerServices
import System.Runtime.ExceptionServices
import System.Runtime.InteropServices
import System.Threading

internal class SdlFramePacing {
  private var displayId uint32
  private var refreshRate float64 = 60.0
  private var intervalTicks float64 = float64(Stopwatch.Frequency) / 60.0
  private var nextDeadline float64
  private var retryDeadline float64
  private var hasValid bool

  internal prop DisplayId uint32 { get -> displayId }
  internal prop RefreshRate float64 { get -> refreshRate }
  private prop Freq float64 { get -> float64(Stopwatch.Frequency) }
  private func LeadTicks() float64 -> intervalTicks > 0.0 ? Math.Min(Freq * 0.001, intervalTicks * 0.25) : 0.0

  internal func Refresh(display uint32, rate float64, nowTicks float64, reset bool) {
    var changed = false
    if display != 0u && motionFinite(rate) && rate > 0.0 {
      changed = !hasValid || displayId != display || refreshRate != rate || intervalTicks <= 0.0
      displayId = display
      refreshRate = rate
      intervalTicks = Freq / rate
      hasValid = true
    } else if intervalTicks <= 0.0 {
      changed = !hasValid
      refreshRate = 60.0
      intervalTicks = Freq / 60.0
    }
    if reset || changed || nextDeadline <= 0.0 {
      nextDeadline = nowTicks
      retryDeadline = 0.0
    }
  }

  internal func IsDue(nowTicks float64) bool ->
    retryDeadline <= nowTicks && (nextDeadline <= 0.0 || nextDeadline - LeadTicks() <= nowTicks)

  internal func WaitMilliseconds(nowTicks float64, fallbackMs int32) int32 {
    let retrying = retryDeadline > nowTicks
    if !retrying && IsDue(nowTicks) { return 0 }
    let ms = ((retrying ? retryDeadline : nextDeadline) - nowTicks) * 1000.0 / Freq
    let r = retrying ? Math.Ceiling(ms) : Math.Floor(ms)
    return r >= float64(fallbackMs) ? fallbackMs : Math.Max(1, int32(r))
  }

  internal func Defer(nowTicks float64) {
    retryDeadline = nowTicks + (intervalTicks > 0.0 ? intervalTicks : Freq / 60.0)
  }

  internal func Retry(nowTicks float64) { retryDeadline = nowTicks + Freq * 0.001 }

  internal func MarkFrame(nowTicks float64) {
    retryDeadline = 0.0
    nextDeadline = intervalTicks <= 0.0 ? nowTicks
      : (nextDeadline <= 0.0 ? nowTicks + intervalTicks
      : (nextDeadline <= nowTicks
        ? nextDeadline + (Math.Floor((nowTicks - nextDeadline) / intervalTicks) + 1.0) * intervalTicks
        : nextDeadline + intervalTicks))
  }
}

internal shared class SdlApplicationActivation {
  private var docs List[Uri]?
  private var rejected bool
  private var textBytes int32

  internal func Receive(kind SDLEventType, data nint) {
    docs ??= List[Uri](ApplicationActivation.MaxItems)
    let pending = docs!!
    if kind == SDLEventType.DropBegin { Reset() }
    else if kind == SDLEventType.DropFile {
      if rejected { return }
      let len = data != nint(0) ? WinApi.Utf8Len(data, ApplicationActivation.MaxStringBytes) : -1
      let target Uri? = len >= 0 && len <= ApplicationActivation.MaxStringBytes
        && Uri.TryCreate(Marshal.PtrToStringUTF8(data, len), UriKind.Absolute, out var t) ? t : nil
      if target == nil || pending.Count >= ApplicationActivation.MaxItems
        || len > ApplicationActivation.MaxRequestBytes - textBytes {
        rejected = true
        pending.Clear()
        return
      }
      textBytes += len
      pending.Add(target)
    } else if kind == SDLEventType.DropComplete {
      try { if !rejected && pending.Count != 0 { Deliver(pending) } } finally { Reset() }
    }
  }

  internal func Reset() {
    docs?.Clear()
    rejected = false
    textBytes = 0
  }

  private func Deliver(list List[Uri]) {
    let initAct = Application.IsInitialActivation
    if list.All((d) -> d.IsFile) {
      Application.PostActivation(ApplicationActivation{
        Kind: ApplicationActivationKind.OpenDocuments, IsInitial: initAct, Documents: list,
      })
      return
    }
    for d in list {
      Application.PostActivation(d.IsFile
        ? ApplicationActivation{
            Kind: ApplicationActivationKind.OpenDocuments, IsInitial: initAct, Documents: []Uri{ d },
          }
        : ApplicationActivation{ Kind: ApplicationActivationKind.OpenUri, IsInitial: initAct, Target: d })
    }
  }
}

internal unsafe partial class SdlRuntime {
  shared {
    private const WaylandNote string =
      " Log in to a native Wayland session. X11 and XWayland are not supported."
    private const ReqSub uint32 = uint32(SDLInitFlags.Video | SDLInitFlags.Events)
    @DllImport("libdl.so.2", EntryPoint: "dlopen")
    private func OpenMainModule(path nint, flags int32) nint;
    @DllImport("winmm.dll", ExactSpelling: true)
    private func timeBeginPeriod(uPeriod uint32) uint32;
    @DllImport("winmm.dll", ExactSpelling: true)
    private func timeEndPeriod(uPeriod uint32) uint32;
    private let sync object = Object()
    private let handlers Dictionary[uint32, Action[SDLEvent]] = Dictionary[uint32, Action[SDLEvent]]()
    private let liveExposed Dictionary[uint32, Action[uint64]] = Dictionary[uint32, Action[uint64]]()
    private let cursors []nint = [int32(Cursor.ResizeWest) + 1]nint
    private let cursorIds []int32 = []int32{
      0, 11, 1, 3, 9, 10, 2, 4, 7, 8, 5, 6, 12, 13, 14, 15, 16, 17, 18, 19,
    }
    private var snapshot []?Action[SDLEvent]
    private var sdlLib nint
    private let libReady bool = ConfigureLibrary()
    private var mainThreadId int32
    private var references int32
    private var wakeEventType uint32
    private var wakePending int32
    private var eventModifierMask uint16
    private var inEventPump bool
    private var inLiveWatch bool
    private var liveWatchInstalled bool
    private var pendingCallbackException Exception?
    private var currentCursor Cursor = Cursor.Default
    private var appConfigured bool
    private var videoDriver string = ""
    private var isWayland bool
    private var vulkanRefCount int32
    private var vulkanLoaded bool
    private var vulkanProcAddr nint
    private var vulkanExts []?string
    private var directLoader nint
    private var winHighResTimer bool

    internal func SetHighResolutionTimer(active bool) {
      if !PlatOs.Win || winHighResTimer == active { return }
      if active {
        if timeBeginPeriod(1u) == 0u { winHighResTimer = true }
      } else {
        let _ = timeEndPeriod(1u)
        winHighResTimer = false
      }
    }

    internal prop ReferenceCountsForTest (int32, int32) {
      get { lock sync { return (references, vulkanRefCount) } }
    }
    internal prop EventModifierMask uint16 { get -> eventModifierMask }
    internal func SyncModifierMask(mask uint16) -> eventModifierMask = mask
    internal prop InEventPump bool { get -> inEventPump }
    internal prop InLiveWatch bool { get -> inLiveWatch }
    internal prop VideoDriver string { get -> videoDriver != "" ? videoDriver : CurrentVideoDriver() }
    internal prop IsWayland bool {
      get -> videoDriver != "" ? isWayland
        : String.Equals(CurrentVideoDriver(), "wayland", StringComparison.OrdinalIgnoreCase)
    }

    private func Fail(msg string) Exception -> InvalidOperationException(msg)
    private func FailSdl(op string) Exception -> InvalidOperationException(op + " failed: " + SDL.GetErrorS())

    internal func CurrentVideoDriver() string ->
      Marshal.PtrToStringUTF8(nint(SDL.SDL_GetCurrentVideoDriver())) ?? ""
    internal func GetHint(name string) string? -> Marshal.PtrToStringUTF8(nint(SDL.SDL_GetHint(name)))
    internal func GetDisplayName(id uint32) string ->
      Marshal.PtrToStringUTF8(nint(SDL.SDL_GetDisplayName(id))) ?? ""
    internal func WaylandDisplay() nint ->
      SDL.GetPointerPropertyRaw(SDL.SDL_GetGlobalProperties(), "SDL.video.wayland.wl_display", nint(0))

    internal func HasWaylandDisplayError() bool {
      let d = PlatOs.Lin && IsWayland ? WaylandDisplay() : nint(0)
      if d == nint(0) { return false }
      try { return WaylandBackdrop.wl_display_get_error(d) != 0 }
      catch (e Exception) when (e is DllNotFoundException || e is EntryPointNotFoundException) {
        return false
      }
    }

    internal func EnsureLibrary() { if !libReady { throw Fail("Goo could not configure SDL3 symbols.") } }

    private func ConfigureLibrary() bool {
      if PlatOs.Lin && !RuntimeFeature.IsDynamicCodeSupported {
        let h = OpenMainModule(nint(0), 2)
        if h == nint(0) { throw Fail("Goo could not access the static SDL3 symbols.") }
        if NativeLibrary.TryGetExport(h, "SDL_IsMainThread", out var sym) && sym != nint(0) { return true }
      }
      if !PlatOs.Droid {
        GooNativeResolver.EnsureRegistered()
        sdlLib = GooNativeResolver.LoadRequiredSdl()
      }
      return true
    }

    internal func RegisterDllImportResolver(target Assembly) {
      let _ = libReady
      if sdlLib != nint(0) { GooNativeResolver.RegisterSdlResolver(target) }
    }

    internal func ApplyApplicationIdentity(name string, version string, identifier string) {
      lock (sync) {
        if appConfigured { return }
        if SDL.SDL_WasInit(0u) != 0u {
          throw Fail("Goo application metadata must be configured before SDL initialization.")
        }
        if SDL.SDL_SetAppMetadata(name, version, identifier) == 0 { throw FailSdl("SDL_SetAppMetadata") }
        appConfigured = true
      }
    }

    internal func Register(windowId uint32, handler Action[SDLEvent], live Action[uint64]? = nil) {
      RequireMainThread("SDL event registration")
      handlers[windowId] = handler
      snapshot = nil
      if let expose = live { liveExposed[windowId] = expose }
    }

    internal func Unregister(windowId uint32) {
      RequireMainThread("SDL event unregistration")
      handlers.Remove(windowId)
      liveExposed.Remove(windowId)
      snapshot = nil
    }

    internal func CaptureCallbackException(error Exception) { pendingCallbackException ??= error }

    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvCdecl)})
    private func WatchLiveWindowEvent(userData nint, nativeEvent nint) uint8 {
      if nativeEvent == nint(0) || SDL.SDL_IsMainThread() == 0 { return uint8(1) }
      let t = SDLEventType((*uint32(nativeEvent))[0])
      if PlatOs.Mac && t == SDLEventType.MouseWheel {
        let tag = MacWheelPrecision.DetectCurrentEvent()
        if tag != 0u {
          let w = *SDLMouseWheelEvent(nativeEvent)
          MacWheelPrecision.Record(w -> Timestamp, w -> WindowID, tag)
        }
        return uint8(1)
      }
      if inEventPump && !inLiveWatch && Window.IsSchedulerRunning
        && (t == SDLEventType.WindowExposed || t == SDLEventType.WindowResized
          || t == SDLEventType.WindowPixelSizeChanged) {
        inLiveWatch = true
        try {
          if t == SDLEventType.WindowExposed {
            let we = *SDLWindowEvent(nativeEvent)
            if we -> Data1 == 1 { Window.ServiceLiveHeartbeat() }
            else if liveExposed.TryGetValue(we -> WindowID, out var cb) {
              cb(we -> Timestamp)
              Window.ServiceLiveResize()
            }
          } else { Window.ServiceLiveResize() }
        } catch (err Exception) { CaptureCallbackException(err) }
        finally { inLiveWatch = false }
      }
      return uint8(1)
    }

    private func PollNext(waitMs int32, out ev SDLEvent) bool {
      ev = SDLEvent{}
      let prev = inEventPump
      inEventPump = true
      var ok = false
      try { ok = waitMs < 0 ? SDL.SDL_PollEvent(&ev) != 0 : SDL.WaitEventTimeout(&ev, waitMs) }
      finally { inEventPump = prev }
      if let err = pendingCallbackException {
        pendingCallbackException = nil
        ExceptionDispatchInfo.Capture(err).Throw()
      }
      return ok
    }

    internal func PollEvents() -> PumpEvents(Int32.MaxValue)
    internal func WaitEvents(timeoutMs int32) -> WaitEventsBounded(timeoutMs, Int32.MaxValue)

    internal func PumpEvents(maxEvents int32) int32 {
      RequireMainThread("SDL event polling")
      var n = 0
      while n < maxEvents && PollNext(-1, out var ev) {
        DispatchOne(ev)
        n++
      }
      return n
    }

    internal func WaitEventsBounded(timeoutMs int32, maxEvents int32) int32 {
      RequireMainThread("SDL event waiting")
      if timeoutMs < 0 { throw ArgumentOutOfRangeException("timeoutMs") }
      if maxEvents <= 0 || !PollNext(timeoutMs, out var ev) { return 0 }
      DispatchOne(ev)
      return maxEvents > 1 ? 1 + PumpEvents(maxEvents - 1) : 1
    }

    internal func Wake() {
      lock (sync) {
        if references == 0 || Interlocked.Exchange(ref wakePending, 1) != 0 { return }
        var ev = SDLEvent{ Type: wakeEventType }
        if SDL.PeepEvents(&ev, 1, SDLEventAction.Addevent, 0u, 0u) != 1 {
          Interlocked.Exchange(ref wakePending, 0)
        }
      }
    }

    internal func SetCursor(value Cursor) {
      RequireMainThread("SDL cursor mutation")
      let idx = int32(value)
      if idx < 0 || idx >= cursorIds.Length { throw ArgumentOutOfRangeException("value") }
      if value == currentCursor { return }
      var cursor = value == Cursor.Default ? SDL.SDL_GetDefaultCursor() : cursors[idx]
      if value != Cursor.Default && cursor == nint(0) {
        cursor = SDL.SDL_CreateSystemCursor(cursorIds[idx])
        if cursor == nint(0) { throw FailSdl("SDL_CreateSystemCursor") }
        cursors[idx] = cursor
      }
      if SDL.SDL_SetCursor(cursor) == 0 { throw FailSdl("SDL_SetCursor") }
      currentCursor = value
    }

    internal func Acquire() {
      lock (sync) {
        RequireMainThread("Window.Open")
        if references == 0 { InitVideo() }
        references++
      }
    }

    private func InitVideo() {
      Application.ApplyNativeIdentity()
      if PlatOs.Lin && SDL.SDL_SetHintWithPriority("SDL_VIDEO_DRIVER", "wayland", 2) == 0 {
        throw PlatformNotSupportedException(
          "Goo requires native Wayland on Linux, but SDL rejected Wayland." + WaylandNote)
      }
      SDL.SDL_SetHint("SDL_MOUSE_FOCUS_CLICKTHROUGH", "1")
      SDL.SDL_SetHint("SDL_QUIT_ON_LAST_WINDOW_CLOSE", "0")
      if PlatOs.Mac { SDL.SDL_SetHint("SDL_MAC_SCROLL_MOMENTUM", "1") }
      if PlatOs.Win && SDL.SDL_RegisterApp("SDL_app", 0x1000u, nint(0)) == 0 {
        throw FailSdl("SDL_RegisterApp")
      }
      var ok = false
      try { ok = SDL.InitSubSystem(ReqSub) } finally { if PlatOs.Win { SDL.SDL_UnregisterApp() } }
      if !ok {
        if PlatOs.Lin {
          throw PlatformNotSupportedException("Goo requires native Wayland on Linux. "
            + "SDL could not initialize Wayland: " + SDL.GetErrorS() + "." + WaylandNote)
        }
        throw FailSdl("SDL_InitSubSystem")
      }
      RequireMainThread("Window.Open")
      if mainThreadId == 0 { mainThreadId = Environment.CurrentManagedThreadId }
      videoDriver = CurrentVideoDriver()
      isWayland = String.Equals(videoDriver, "wayland", StringComparison.OrdinalIgnoreCase)
      if PlatOs.Lin && !isWayland {
        let drv = videoDriver
        videoDriver = ""
        isWayland = false
        SDL.QuitSubSystem(ReqSub)
        throw PlatformNotSupportedException(
          "Goo requires native Wayland on Linux, but SDL initialized '${drv}'." + WaylandNote)
      }
      wakeEventType = SDL.SDL_RegisterEvents(1)
      if wakeEventType == 0u || wakeEventType == uint32.MaxValue {
        SDL.QuitSubSystem(ReqSub)
        throw Fail("SDL_RegisterEvents failed to allocate a wake event type.")
      }
      eventModifierMask = SDL.GetModState()
      Interlocked.Exchange(ref wakePending, 0)
      if (PlatOs.Win || PlatOs.Mac) && !liveWatchInstalled {
        liveWatchInstalled = SDL.SDL_AddEventWatch(nint(&WatchLiveWindowEvent), nint(0)) != 0
      }
    }

    internal func Release() {
      lock (sync) {
        RequireMainThread("SDL subsystem release")
        if references == 0 { return }
        references--
        if references != 0 { return }
        if liveWatchInstalled {
          SDL.SDL_RemoveEventWatch(nint(&WatchLiveWindowEvent), nint(0))
          liveWatchInstalled = false
        }
        eventModifierMask = uint16(0)
        SDL.SDL_SetCursor(SDL.SDL_GetDefaultCursor())
        for c in cursors { if c != nint(0) { SDL.SDL_DestroyCursor(c) } }
        Array.Clear(cursors)
        currentCursor = Cursor.Default
        SdlApplicationActivation.Reset()
        videoDriver = ""
        isWayland = false
        SetHighResolutionTimer(false)
        SDL.QuitSubSystem(ReqSub)
      }
    }

    internal func RequireMainThread(operation string, prefix string = "") {
      EnsureLibrary()
      let cur = Environment.CurrentManagedThreadId
      let exp = Volatile.Read(in mainThreadId)
      if exp != 0 && cur != exp {
        throw Fail("${prefix}${operation} must run on Goo's main UI thread ${exp}; current is ${cur}.")
      }
      if SDL.SDL_IsMainThread() == 0 {
        throw Fail("${prefix}${operation} must run on SDL's main thread; current is ${cur}.")
      }
    }

    internal func DispatchOne(ev SDLEvent) {
      if ev.Type == wakeEventType { Interlocked.Exchange(ref wakePending, 0) }
      let prev = PopupInputContext.Timestamp
      PopupInputContext.Timestamp = ev.Window.Timestamp
      try {
        let t = SDLEventType(ev.Type)
        if ev.Drop.WindowID == 0u && (t == SDLEventType.DropBegin
          || t == SDLEventType.DropFile || t == SDLEventType.DropComplete) {
          SdlApplicationActivation.Receive(t, nint(ev.Drop.Data))
          return
        }
        if t == SDLEventType.KeyDown || t == SDLEventType.KeyUp { eventModifierMask = ev.Key.Mod }
        else if t == SDLEventType.WindowFocusGained { eventModifierMask = SDL.GetModState() }
        else if t == SDLEventType.WindowFocusLost { eventModifierMask = uint16(0) }
        if t == SDLEventType.Quit || t == SDLEventType.Terminating || t == SDLEventType.SystemThemeChanged
          || t == SDLEventType.LocaleChanged
          || (t >= SDLEventType.DisplayFirst && t <= SDLEventType.DisplayLast)
          || (t == SDLEventType.PenProximityOut && ev.Pen.WindowID == 0u) {
          let list = snapshot ?? handlers.Values.ToArray()
          snapshot = list
          for h in list { h(ev) }
        } else {
          let wid = WindowIdOf(ev, t)
          if wid != 0u && handlers.TryGetValue(wid, out var h) { h(ev) }
        }
      } finally { PopupInputContext.Timestamp = prev }
    }

    private func WindowIdOf(ev SDLEvent, t SDLEventType) uint32 {
      if SdlPinchEventNative.Matches(ev.Type) { return SdlPinchEventNative.WindowIdFor(ev) }
      if t >= SDLEventType.FingerDown && t <= SDLEventType.FingerCanceled { return ev.Tfinger.WindowID }
      if (t >= SDLEventType.WindowFirst && t <= SDLEventType.WindowLast)
        || (t >= SDLEventType.MouseMotion && t <= SDLEventType.MouseWheel)
        || (t >= SDLEventType.DropFile && t <= SDLEventType.DropPosition)
        || (t >= SDLEventType.PenProximityIn && t <= SDLEventType.PenAxis)
        || t == SDLEventType.KeyDown || t == SDLEventType.KeyUp || t == SDLEventType.TextInput
        || t == SDLEventType.TextEditing || t == SDLEventType.TextEditingCandidates {
        return ev.Window.WindowID
      }
      return 0u
    }

    private func TryLoadLib(path string, out h nint) bool ->
      VulkanDiagnostics.StartupReportEnabled
        ? VulkanStartupReport.TryLoad(path, out h) : NativeLibrary.TryLoad(path, out h)

    internal func AcquireVulkan() bool {
      lock (sync) {
        RequireMainThread("SDL Vulkan acquisition")
        if vulkanRefCount > 0 {
          if !vulkanLoaded || vulkanExts == nil { throw Fail("SDL Vulkan loader state is invalid.") }
          if vulkanRefCount == Int32.MaxValue { throw OverflowException("SDL Vulkan refcount overflow.") }
          vulkanRefCount++
          return true
        }
        if vulkanLoaded || vulkanExts != nil { throw Fail("SDL Vulkan loader state is invalid.") }
        try {
          VulkanDrivers.Freeze()
          if VulkanDrivers.ManualLoader { return AcquireManualVulkan() }
          if SDL.SDL_Vulkan_LoadLibrary(nil) == 0 {
            throw Fail(NoVulkanDevices() ? VulkanWindowTarget.NoUsableDriverMessage()
              : "SDL Vulkan loader initialization failed: " + SDL.GetErrorS())
          }
          try {
            let proc = SDL.SDL_Vulkan_GetVkGetInstanceProcAddr()
            if proc == nint(0) { throw Fail("SDL Vulkan instance procedure lookup failed.") }
            var count = 0u
            let raw = SDL.SDL_Vulkan_GetInstanceExtensions(&count)
            if raw == nil || count == 0u || count > uint32(Int32.MaxValue) {
              throw Fail("SDL Vulkan instance extension lookup failed: " + SDL.GetErrorS())
            }
            let list = List[string](int32(count))
            for i in 0 ... int32(count) {
              let v = Marshal.PtrToStringUTF8(nint(raw[i])) ?? ""
              if v.Length != 0 { list.Add(v) }
            }
            if list.Count == 0 { throw Fail("SDL returned no Vulkan instance extensions.") }
            vulkanProcAddr = proc
            vulkanExts = list.ToArray()
            vulkanLoaded = true
            vulkanRefCount = 1
            return true
          } catch {
            SDL.SDL_Vulkan_UnloadLibrary()
            ResetVulkan()
            vulkanRefCount = 0
            rethrow
          }
        } catch (err Exception) when (err is InvalidOperationException || err is DllNotFoundException
          || err is EntryPointNotFoundException || err is BadImageFormatException) {
          throw GraphicsUnavailableException(err.Message, err)
        }
      }
    }

    private func AcquireManualVulkan() bool {
      if directLoader == nint(0) {
        if PlatOs.Win && VulkanDrivers.Enabled {
          TryLoadLib(Path.Combine(AppContext.BaseDirectory, "vulkan-1.dll"), out directLoader)
        }
        if directLoader == nint(0) {
          let sys = Environment.GetFolderPath(Environment.SpecialFolder.System)
          TryLoadLib(PlatOs.Win ? Path.Combine(sys, "vulkan-1.dll") : "libvulkan.so.1", out directLoader)
        }
        if directLoader != nint(0) {
          var ver = 0u
          if NativeLibrary.TryGetExport(directLoader, "vkEnumerateInstanceVersion", out var addr) {
            if let fn = addr as (unmanaged[Cdecl](*uint32) -> VkResult)? { fn(&ver) }
          }
          if ver < ((1u << 22) | (3u << 12) | 238u) {
            NativeLibrary.Free(directLoader)
            directLoader = nint(0)
          }
        }
        if directLoader == nint(0) {
          throw Fail("Direct Vulkan driver loading requires a Vulkan 1.3.238 or newer loader.")
        }
      }
      let surf = PlatOs.Win ? "VK_KHR_win32_surface"
        : (CurrentVideoDriver() == "wayland" ? "VK_KHR_wayland_surface"
        : throw PlatformNotSupportedException("Direct Vulkan loading on Linux requires Wayland."))
      vulkanProcAddr = NativeLibrary.GetExport(directLoader, "vkGetInstanceProcAddr")
      vulkanExts = []string{ "VK_KHR_surface", surf }
      vulkanLoaded = true
      vulkanRefCount = 1
      return true
    }

    private func NoVulkanDevices() bool {
      let name = PlatOs.Win ? "vulkan-1.dll" : "libvulkan.so.1"
      if !TryLoadLib(name, out var lib) { return true }
      try {
        guard let create = NativeLibrary.GetExport(lib, "vkCreateInstance")
          as (unmanaged[Cdecl](*VkInstanceCreateInfo, *VkAllocationCallbacks, *VkInstance) -> VkResult)?
          else { return false }
        var info = VkInstanceCreateInfo{ sType: VkConstants.VK_STRUCTURE_TYPE_INSTANCE_CREATE_INFO }
        var inst = VkInstance.Null
        let res = create(&info, nil, &inst)
        if res == VkConstants.VK_ERROR_INCOMPATIBLE_DRIVER { return true }
        if res != VkConstants.VK_SUCCESS { return false }
        guard let destroy = NativeLibrary.GetExport(lib, "vkDestroyInstance")
          as (unmanaged[Cdecl](VkInstance, *VkAllocationCallbacks) -> void)? else { return false }
        try {
          guard let enumDev = NativeLibrary.GetExport(lib, "vkEnumeratePhysicalDevices")
            as (unmanaged[Cdecl](VkInstance, *uint32, *VkPhysicalDevice) -> VkResult)? else { return false }
          var count = 0u
          let er = enumDev(inst, &count, nil)
          return er == VkConstants.VK_ERROR_INITIALIZATION_FAILED
            || (er == VkConstants.VK_SUCCESS && count == 0u)
        } finally { destroy(inst, nil) }
      } finally { NativeLibrary.Free(lib) }
    }

    private func RequireVulkan(op string) {
      RequireMainThread(op)
      if vulkanRefCount == 0 || vulkanExts == nil { throw Fail("SDL Vulkan loader is not acquired.") }
    }

    private func ResetVulkan() {
      vulkanLoaded = false
      vulkanProcAddr = nint(0)
      vulkanExts = nil
    }

    internal func GetVulkanGetInstanceProcAddress() nint {
      lock (sync) {
        RequireVulkan("SDL Vulkan procedure lookup")
        return vulkanProcAddr
      }
    }

    internal func GetVulkanInstanceExtensions() []string {
      lock (sync) {
        RequireVulkan("SDL Vulkan instance extension lookup")
        return vulkanExts!!.ToArray()
      }
    }

    internal func ReleaseVulkan() {
      lock (sync) {
        RequireMainThread("SDL Vulkan release")
        if vulkanRefCount == 0 { throw Fail("SDL Vulkan loader is not acquired.") }
        vulkanRefCount--
        if vulkanRefCount != 0 { return }
        try { if vulkanLoaded && !VulkanDrivers.ManualLoader { SDL.SDL_Vulkan_UnloadLibrary() } }
        finally { ResetVulkan() }
      }
    }
  }
}
