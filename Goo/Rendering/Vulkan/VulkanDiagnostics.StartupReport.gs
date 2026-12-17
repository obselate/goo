package Goo

import Microsoft.Win32
import System
import System.Collections.Generic
import System.Diagnostics
import System.IO
import System.Reflection
import System.Runtime.CompilerServices
import System.Runtime.InteropServices
import System.Security.Cryptography
import System.Text
import System.Threading

@StructLayout(LayoutKind.Sequential)
private struct StartupDlInfo {
  internal var FileName nint
  internal var BaseAddress nint
  internal var SymbolName nint
  internal var SymbolAddress nint
}

private sealed class StderrDrain {
  internal let Bytes []uint8 = [4096]uint8
  internal let Done ManualResetEventSlim = ManualResetEventSlim(false)
  internal var Length int32
  internal var Owners int32 = 2
}

internal unsafe sealed class VulkanStartupReport {
  private let text StringBuilder = StringBuilder()
  private let payloads HashSet[string] = HashSet[string](StringComparer.Ordinal)
  private var fallback bool
  private var explicitDrivers bool
  private var selected string = "none"
  private var truncated bool
  private var capture StderrDrain?
  private var savedFd int32 = -1
  private var savedHandle nint
  private var savedFlags uint32
  private var protectedHandle bool
  private var stderrInherits bool

  shared {
    internal var Current VulkanStartupReport?
    private var lastPath string?
    private var writeError string?
    private var reportGate object?
    private let EnvVars []string = []string{
      "VK_DRIVER_FILES", "VK_ICD_FILENAMES", "VK_ADD_DRIVER_FILES", "VK_LOADER_DRIVERS_SELECT",
      "VK_LOADER_DRIVERS_DISABLE", "VK_INSTANCE_LAYERS", "VK_LAYER_PATH", "VK_LOADER_LAYERS_ENABLE",
      "VK_LOADER_LAYERS_DISABLE", "VK_LOADER_DEBUG", "VK_LOADER_DEVICE_SELECT", "SDL_VULKAN_LIBRARY",
      "SDL_VIDEODRIVER", "LD_LIBRARY_PATH", "LD_PRELOAD", "XDG_SESSION_TYPE", "WAYLAND_DISPLAY",
      "XDG_RUNTIME_DIR", "DRI_PRIME", "MESA_VK_DEVICE_SELECT", "MESA_VK_DEVICE_SELECT_FORCE_DEFAULT_DEVICE",
      "__NV_PRIME_RENDER_OFFLOAD", "__VK_LAYER_NV_optimus",
    }

    private prop Gate object {
      get {
        if let ready = reportGate { return ready }
        let created = Object()
        return Interlocked.CompareExchange(ref reportGate, created, nil) ?? created
      }
    }

    private func VkVer(v uint32) string -> "${v >> 22}.${(v >> 12) & 1023u}.${v & 4095u}"
    private func Vtable(ptr nint, slot int32) nint -> Marshal.ReadIntPtr(Marshal.ReadIntPtr(ptr), slot * nint.Size)
    private func FailPInvoke(msg string) -> throw IOException("$msg: ${Marshal.GetLastPInvokeError()}")
    private func EnvOr(name string) string -> Environment.GetEnvironmentVariable(name) ?? "<unset>"

    internal func Begin() bool {
      let sync = Gate
      Monitor.Enter(sync)
      if Current != nil {
        Monitor.Exit(sync)
        return false
      }
      try {
        let r = VulkanStartupReport()
        Current = r
        r.Header()
        r.Attempt("initial")
        return true
      } catch (error Exception) {
        writeError = "${error.GetType().Name}: ${error.Message}"
        vkIgnore(() -> Current?.StopCapture())
        Current = nil
        Monitor.Exit(sync)
        return false
      }
    }

    internal func Finish(error Exception? = nil) {
      if !Monitor.IsEntered(Gate) { return }
      guard let r = Current else { return }
      try {
        r.StopCapture()
        if let failure = error { r.Exception(failure) }
        r.Line("Selected device: ${r.selected}")
        let outcome = if error != nil { "failed" }
          else if r.fallback { "software fallback succeeded (info)" }
          else if r.explicitDrivers { "explicit driver startup succeeded (info)" }
          else { "succeeded" }
        r.Line("Outcome: $outcome")
        if error != nil || r.fallback || r.explicitDrivers {
          r.LoadedPayloads()
          r.Save()
        }
      } catch (failure Exception) { writeError = failure.Message } finally {
        Current = nil
        Monitor.Exit(Gate)
      }
    }

    internal func FailureMessage(message string) string {
      if let path = lastPath { return "$message\nStartup graphics report: $path" }
      return writeError != nil ? "$message\nStartup graphics report could not be written: $writeError" : message
    }

    internal func TryLoad(path string, out library nint) bool {
      library = nint(0)
      guard let report = Current else { return NativeLibrary.TryLoad(path, out library) }
      if Path.IsPathRooted(path) { report.Payload(path) }
      if OperatingSystem.IsWindows() {
        library = LoadLibraryEx(path, nint(0), 0u)
        let err = Marshal.GetLastPInvokeError()
        if library == nint(0) {
          let buf *char = stackalloc[1024]char
          let len = FormatMessage(0x1200u, nint(0), uint32(err), 0u, buf, 1024u, nint(0))
          let msg = len == 0u ? "unavailable" : String(buf, 0, int32(len)).Trim()
          report.Line("Native load failed: $path GetLastError=$err FormatMessage=$msg")
          return false
        }
        let buf = [32768]char
        var len uint32
        fixed ptr *char = buf { len = GetModuleFileName(library, ptr, uint32(buf.Length)) }
        report.Payload(len == 0u ? path : String(buf, 0, int32(len)))
      } else {
        try { library = NativeLibrary.Load(path) } catch (error Exception) {
          report.Line("Native load failed: $path\n$error")
          return false
        }
        var addr nint
        var info = StartupDlInfo{}
        let dlOk = NativeLibrary.TryGetExport(library, "vkGetInstanceProcAddr", out addr)
          && (OperatingSystem.IsMacOS() ? MacDlAddr(addr, &info) : LinuxDlAddr(addr, &info)) != 0
        if dlOk { report.Payload(Marshal.PtrToStringUTF8(info.FileName) ?? path) }
        else if Path.IsPathRooted(path) { report.Payload(path) }
        else { report.Line("Native loader resolved: $path (module path unavailable)") }
      }
      return true
    }

    internal func Load(path string) nint {
      if TryLoad(path, out var lib) { return lib }
      throw DllNotFoundException(
        "Cannot load native graphics library '$path'. See native load errors in the startup graphics report.")
    }

    private func Read(path string) string {
      try {
        using let r = File.OpenText(path)
        let buf = [2048]char
        return String(buf, 0, r.ReadBlock(buf, 0, buf.Length)).Trim()
      } catch (e Exception) { return "<unavailable: ${e.Message}>" }
    }

    private func ReleaseCom(v nint) { let _ = (cast[unmanaged[Stdcall](nint) -> uint32](Vtable(v, 2)))(v) }

    private func Dup(fd int32) int32 {
      if OperatingSystem.IsLinux() { return LinuxFcntl(fd, 1030, 0) }
      if !OperatingSystem.IsWindows() { return UnixDup(fd) }
      let prev = SetInvalidParam(nint(&OnClosedStderr))
      try {
        let dup = WinDup(fd)
        if dup >= 0 && SetHandleInfo(GetOsHandle(dup), 1u, 0u) == 0 {
          let err = Marshal.GetLastPInvokeError()
          CloseFd(dup)
          throw IOException("Cannot protect saved stderr: $err")
        }
        return dup
      } finally { SetInvalidParam(prev) }
    }

    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvCdecl)})
    private func OnClosedStderr(e nint, f nint, file nint, line uint32, res nuint) { }

    private func CloseFd(fd int32) {
      let _ = OperatingSystem.IsWindows() ? WinClose(fd) : UnixClose(fd)
    }

    @DllImport("dxgi.dll", EntryPoint: "CreateDXGIFactory1")
    private func CreateDxgiFactory(id *Guid, f *nint) int32;
    @DllImport("user32.dll") private func GetSystemMetrics(index int32) int32;
    @DllImport("libdl.so.2", EntryPoint: "dladdr") private func LinuxDlAddr(addr nint, info *StartupDlInfo) int32;
    @DllImport("/usr/lib/libSystem.B.dylib", EntryPoint: "dladdr")
    private func MacDlAddr(addr nint, info *StartupDlInfo) int32;
    @DllImport("kernel32.dll", EntryPoint: "LoadLibraryExW", CharSet: CharSet.Unicode, SetLastError: true)
    private func LoadLibraryEx(path string, file nint, flags uint32) nint;
    @DllImport("kernel32.dll", EntryPoint: "FormatMessageW", CharSet: CharSet.Unicode)
    private func FormatMessage(f uint32, s nint, e uint32, l uint32, b *char, sz uint32, a nint) uint32;
    @DllImport("kernel32.dll", EntryPoint: "GetModuleFileNameW", CharSet: CharSet.Unicode)
    private func GetModuleFileName(m nint, b *char, sz uint32) uint32;
    @DllImport("kernel32.dll") private func GetStdHandle(kind int32) nint;
    @DllImport("kernel32.dll") private func SetStdHandle(kind int32, h nint) int32;
    @DllImport("kernel32.dll", EntryPoint: "GetHandleInformation", SetLastError: true)
    private func GetHandleInfo(h nint, out flags uint32) int32;
    @DllImport("kernel32.dll", EntryPoint: "SetHandleInformation", SetLastError: true)
    private func SetHandleInfo(h nint, mask uint32, flags uint32) int32;
    @DllImport("kernel32.dll") private func WriteFile(h nint, buf nint, len uint32, out w uint32, ov nint) int32;
    @DllImport("ucrtbase.dll", EntryPoint: "_pipe", SetLastError: true)
    private func WinPipe(@Out fds []int32, sz uint32, mode int32) int32;
    @DllImport("ucrtbase.dll", EntryPoint: "_dup", SetLastError: true) private func WinDup(fd int32) int32;
    @DllImport("ucrtbase.dll", EntryPoint: "_set_thread_local_invalid_parameter_handler")
    private func SetInvalidParam(h nint) nint;
    @DllImport("ucrtbase.dll", EntryPoint: "_dup2", SetLastError: true)
    private func WinDup2(s int32, d int32) int32;
    @DllImport("ucrtbase.dll", EntryPoint: "_close") private func WinClose(fd int32) int32;
    @DllImport("ucrtbase.dll", EntryPoint: "_read", SetLastError: true)
    private func WinRead(fd int32, buf nint, len uint32) int32;
    @DllImport("ucrtbase.dll", EntryPoint: "_write", SetLastError: true)
    private func WinWrite(fd int32, buf nint, len uint32) int32;
    @DllImport("ucrtbase.dll", EntryPoint: "_get_osfhandle") private func GetOsHandle(fd int32) nint;
    @DllImport("ucrtbase.dll", EntryPoint: "fflush") private func WinFlush(f nint) int32;
    @DllImport("libc", EntryPoint: "pipe", SetLastError: true) private func UnixPipe(@Out fds []int32) int32;
    @DllImport("libc", EntryPoint: "pipe2", SetLastError: true)
    private func LinuxPipe(@Out fds []int32, flags int32) int32;
    @DllImport("libc", EntryPoint: "fcntl", SetLastError: true)
    private func LinuxFcntl(fd int32, cmd int32, arg int32) int32;
    @DllImport("libc", EntryPoint: "dup3", SetLastError: true)
    private func LinuxDup3(s int32, d int32, flags int32) int32;
    @DllImport("libc", EntryPoint: "dup", SetLastError: true) private func UnixDup(fd int32) int32;
    @DllImport("libc", EntryPoint: "dup2", SetLastError: true) private func UnixDup2(s int32, d int32) int32;
    @DllImport("libc", EntryPoint: "close") private func UnixClose(fd int32) int32;
    @DllImport("libc", EntryPoint: "read", SetLastError: true)
    private func UnixRead(fd int32, buf nint, len nuint) nint;
    @DllImport("libc", EntryPoint: "write", SetLastError: true)
    private func UnixWrite(fd int32, buf nint, len nuint) nint;
    @DllImport("libc", EntryPoint: "fflush") private func UnixFlush(f nint) int32;
  }

  private func Line(value string) {
    let rem = 20000 - text.Length
    if rem <= 0 {
      truncated = true
      return
    }
    if value.Length < rem - 1 { text.AppendLine(value) }
    else {
      truncated = true
      text.AppendLine(value.Substring(0, Math.Max(0, rem - 1)))
    }
  }

  private func Header() {
    lastPath = nil
    writeError = nil
    let entry = Assembly.GetEntryAssembly()?.GetName()
    let srPath = VulkanDiagnostics.StartupReportPath
    let srText = if let p = srPath { p == "" ? "<default>" : p } else { "<disabled>" }
    for l in []string{
      "Goo startup graphics report",
      "UTC: ${DateTimeOffset.UtcNow.ToString("O")}",
      "Application: ${entry?.Name ?? "application"}",
      "Application version: ${entry?.Version?.ToString() ?? "unknown"}",
      "Executable: ${Environment.ProcessPath ?? "unknown"}",
      "Application directory: ${AppContext.BaseDirectory}",
      "Goo version: ${typeof(VulkanDrivers).Assembly.GetName().Version?.ToString() ?? "unknown"}",
      "OS: ${RuntimeInformation.OSDescription}",
      "OS version/build: ${Environment.OSVersion.Version}",
      "Architecture: OS=${RuntimeInformation.OSArchitecture} process=${RuntimeInformation.ProcessArchitecture}",
      "Preflight: https://github.com/obselate/goo/blob/main/docs/platform-preflight.md",
      "VulkanDiagnostics.Enabled=${VulkanDiagnostics.Enabled}",
      "VulkanDrivers.StartupReportPath=$srText",
      "Environment (before diagnostics overrides):",
    } { Line(l) }
    for name in EnvVars { Line("  $name=${EnvOr(name)}") }
    Platform()
  }

  private func Attempt(name string) {
    let drivers = VulkanDrivers.Direct
    let exclusive = VulkanDrivers.Exclusive
    explicitDrivers = explicitDrivers || drivers.Count != 0 || exclusive
    let policy = if VulkanDrivers.ExplicitlyConfigured { "disabled by explicit driver settings" }
      else if RendererSelection.Preference != RendererPreference.Automatic { "disabled by renderer preference" }
      else { "enabled (built-in software renderer)" }
    let reason = RendererSelection.SoftwareReason
    for l in []string{
      "", "Attempt: $name at ${DateTimeOffset.UtcNow.ToString("O")}",
      "VulkanDrivers.Exclusive=$exclusive",
      "VulkanDrivers.Direct=${drivers.Count == 0 ? "<empty>" : string.Join(", ", drivers)}",
      "Renderer preference: ${RendererSelection.Preference}",
      "Automatic software fallback: $policy",
      "Fallback reason: ${reason == "" ? "<none>" : reason}",
      "VK_LOADER_DEBUG=${EnvOr("VK_LOADER_DEBUG")}",
    } { Line(l) }
    StartCapture()
  }

  internal func Fallback(error Exception) {
    StopCapture()
    Exception(error)
    Line("Fallback reason: ${error.Message}")
    Line("Selected device: $selected")
    Line("Outcome: retrying with built-in software renderer (info)")
    fallback = true
    selected = "Goo software rasterizer"
    Attempt("software fallback")
  }

  internal func ReuseRuntime() {
    explicitDrivers = false
    Line("Using an existing graphics runtime")
  }

  internal func Device(name string) { selected = name }

  internal func Device(f VulkanSharedDeviceFacts) {
    selected = "${f.DeviceName} vendor=0x${f.VendorId.ToString("x4")} device=0x${f.DeviceId.ToString("x4")}"
      + " driver=${f.DriverVersion} Vulkan=${VkVer(f.ApiVersion)}"
  }

  internal func Adapter(p *VkPhysicalDeviceProperties) {
    let name = Marshal.PtrToStringUTF8(nint(&p[0].deviceName[0])) ?? "unknown"
    Line("Vulkan adapter: $name vendor=0x${p[0].vendorID.ToString("x4")}"
      + " device=0x${p[0].deviceID.ToString("x4")} driver(raw)=${p[0].driverVersion}"
      + " Vulkan=${VkVer(p[0].apiVersion)}")
  }

  internal func Exception(error Exception) {
    let typeName = error.GetType().FullName ?? error.GetType().Name
    Line("Exception: $typeName HResult=0x${error.HResult.ToString("x8")}: ${error.Message}")
    if error is AggregateException agg {
      for inner in agg.InnerExceptions { Exception(inner) }
    } else if let inner = error.InnerException { Exception(inner) }
  }

  internal func Payload(path string) {
    if !payloads.Add(path) { return }
    try {
      using let f = File.OpenRead(path)
      Line("Native payload: ${Path.GetFullPath(path)} bytes=${f.Length}"
        + " SHA-256=${Convert.ToHexString(SHA256.HashData(f))}")
    } catch (e Exception) { Line("Native payload: $path unavailable: ${e.Message}") }
  }

  private func LoadedPayloads() {
    if let exe = Environment.ProcessPath { Payload(exe) }
    try {
      using let proc = Process.GetCurrentProcess()
      for m ProcessModule in proc.Modules {
        let p = m.FileName
        if p.Contains("vulkan", StringComparison.OrdinalIgnoreCase)
          || p.Contains("MoltenVK", StringComparison.OrdinalIgnoreCase)
          || p.Contains("SDL", StringComparison.OrdinalIgnoreCase) { Payload(p) }
      }
    } catch (e Exception) { Line("Loaded native module inventory unavailable: ${e.Message}") }
  }

  private func Save() {
    let app = Path.GetFileName(Assembly.GetEntryAssembly()?.GetName().Name ?? "application")
    let cfg = VulkanDrivers.StartupReportPath
    let tmp = Path.Combine(Path.GetTempPath(), "Goo", app, "startup-graphics.log")
    let data = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)
    let pref = !string.IsNullOrEmpty(cfg) ? cfg
      : (data == "" ? tmp : Path.Combine(data, "Goo", app, "startup-graphics.log"))
    for path in []string{ pref, tmp } {
      try {
        let full = Path.GetFullPath(path)
        Directory.CreateDirectory(Path.GetDirectoryName(full)!!)
        File.WriteAllText(
          full, text.ToString() + (truncated ? "\n[Report truncated to fit 64 KiB]\n" : ""), UTF8Encoding(false))
        lastPath = full
        VulkanDrivers.SetStartupReportPath(full)
        writeError = nil
        return
      } catch (e Exception) { writeError = "$path: ${e.Message}" }
    }
  }

  private func Platform() {
    Line("")
    Line("Platform and adapters:")
    try {
      let ssh = !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("SSH_CONNECTION"))
      if OperatingSystem.IsWindows() { WindowsPlatform() }
      else if OperatingSystem.IsLinux() {
        Line("OS release: ${Read("/etc/os-release")}")
        Line("Remote session: SSH=$ssh XRDP_SESSION=${EnvOr("XRDP_SESSION")}")
        Machine("${Read("/sys/class/dmi/id/sys_vendor")} / ${Read("/sys/class/dmi/id/product_name")}")
        if Directory.Exists("/sys/class/drm") {
          for card in Directory.EnumerateDirectories("/sys/class/drm", "card*") {
            let dev = Path.Combine(card, "device")
            if !File.Exists(Path.Combine(dev, "vendor")) { continue }
            let drv = Directory.ResolveLinkTarget(Path.Combine(dev, "driver"), true)?.Name ?? "unknown"
            Line("Adapter: ${Path.GetFileName(card)} vendor=${Read(Path.Combine(dev, "vendor"))}"
              + " device=${Read(Path.Combine(dev, "device"))} driver=$drv"
              + " version=${Read("/sys/module/$drv/version")} driver date=<not exposed by sysfs>")
          }
        }
        Line("Kernel driver build: ${Read("/proc/version")}")
      } else {
        Line("Remote session: SSH=$ssh")
        Line("VM and OS adapter inventory: not exposed by this platform. See Vulkan device records.")
      }
    } catch (e Exception) { Line("Platform inventory unavailable: ${e.Message}") }
  }

  private func RegVal(k RegistryKey?, name string) string -> k?.GetValue(name)?.ToString() ?? "unknown"

  private func WindowsPlatform() {
    using let os = Registry.LocalMachine.OpenSubKey("SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion")
    Line("Windows caption: ${RegVal(os, "ProductName")} version=${RegVal(os, "DisplayVersion")}"
      + " build=${RegVal(os, "CurrentBuildNumber")}.${RegVal(os, "UBR")}")
    Line("Remote session: SM_REMOTESESSION=${GetSystemMetrics(0x1000)}")
    using let bios = Registry.LocalMachine.OpenSubKey("HARDWARE\\DESCRIPTION\\System\\BIOS")
    Machine("${RegVal(bios, "SystemManufacturer")} / ${RegVal(bios, "SystemProductName")}")
    var factory nint
    var iid = Guid("770aae78-f26f-4dba-a829-253c83d1b387")
    let hr = CreateDxgiFactory(&iid, &factory)
    if hr < 0 {
      Line("DXGI enumeration failed: HRESULT=${hr.ToString("x8")}")
      return
    }
    try {
      let enumFn = cast[unmanaged[Stdcall](nint, uint32, *nint) -> int32](Vtable(factory, 12))
      for i in 0 ... 64 {
        var adapter nint
        let r = enumFn(factory, uint32(i), &adapter)
        if r == -2005270526 { break }
        if r < 0 {
          Line("DXGI adapter enumeration failed: HRESULT=${r.ToString("x8")}")
          break
        }
        try {
          let descFn = cast[unmanaged[Stdcall](nint, *uint8) -> int32](Vtable(adapter, 10))
          let desc *uint8 = stackalloc[320]uint8
          if descFn(adapter, desc) < 0 { continue }
          let vendor = Marshal.ReadInt32(nint(desc), 256).ToString("x4")
          let dev = Marshal.ReadInt32(nint(desc), 260).ToString("x4")
          let descName = Marshal.PtrToStringUni(nint(desc)) ?? "unknown"
          Line("DXGI adapter: $descName vendor=0x$vendor device=0x$dev")
          WindowsDriver(vendor, dev)
        } finally { ReleaseCom(adapter) }
      }
    } finally { ReleaseCom(factory) }
  }

  private func WindowsDriver(vendor string, dev string) {
    using let adapters = Registry.LocalMachine.OpenSubKey(
      "SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}")
    if let keys = adapters?.GetSubKeyNames() {
      for name in keys {
        using let d = adapters?.OpenSubKey(name)
        let m = d?.GetValue("MatchingDeviceId")?.ToString() ?? ""
        if !m.Contains("ven_$vendor", StringComparison.OrdinalIgnoreCase)
          || !m.Contains("dev_$dev", StringComparison.OrdinalIgnoreCase) { continue }
        Line("  Driver: ${RegVal(d, "ProviderName")} version=${RegVal(d, "DriverVersion")}"
          + " date=${RegVal(d, "DriverDate")}")
        return
      }
    }
    Line("  Driver version/date: unavailable in display adapter registry")
  }

  private func Machine(name string) {
    Line("System manufacturer/model: $name")
    for marker in []string{ "virtual", "vmware", "kvm", "qemu", "xen", "parallels", "bhyve" } {
      if name.Contains(marker, StringComparison.OrdinalIgnoreCase) {
        Line("VM detection: detected from system manufacturer/model")
        return
      }
    }
    Line("VM detection: not detected from system manufacturer/model")
  }

  private func MoveOffStderr(fd int32) int32 {
    if fd != 2 { return fd }
    try { return Dup(fd) } finally { CloseFd(fd) }
  }

  private func StartCapture() {
    var readerFd = -1
    var redirected = false
    try {
      Console.Error.Flush()
      let fds = [2]int32
      let isWin = OperatingSystem.IsWindows()
      savedHandle = isWin ? GetStdHandle(-12) : nint(0)
      savedFd = Dup(2)
      stderrInherits = true
      if isWin {
        var flags = 1u
        if savedHandle != nint(0) && savedHandle != nint(-1) && GetHandleInfo(savedHandle, out flags) == 0 {
          FailPInvoke("Cannot read stderr handle flags")
        }
        savedFlags = flags
        if savedFd >= 0 {
          let crt = GetOsHandle(2)
          if crt == savedHandle {
            if SetHandleInfo(savedHandle, 2u, 2u) == 0 { FailPInvoke("Cannot preserve stderr handle") }
            protectedHandle = true
          } else if GetHandleInfo(crt, out flags) == 0 { FailPInvoke("Cannot read CRT stderr handle flags") }
          stderrInherits = (flags & 1u) != 0u
        }
      } else if OperatingSystem.IsLinux() && savedFd >= 0 {
        let flags = LinuxFcntl(2, 1, 0)
        if flags < 0 { FailPInvoke("Cannot read stderr descriptor flags") }
        stderrInherits = (flags & 1) == 0
      }
      let r = isWin ? WinPipe(fds, 4096u, 0x8080)
        : (OperatingSystem.IsLinux() ? LinuxPipe(fds, 0x80000) : UnixPipe(fds))
      if r != 0 { FailPInvoke("stderr pipe failed") }
      readerFd = MoveOffStderr(fds[0])
      let writerFd = MoveOffStderr(fds[1])
      if readerFd < 0 || writerFd < 0 || DupToStderr(writerFd) < 0 {
        let err = Marshal.GetLastPInvokeError()
        if writerFd >= 0 { CloseFd(writerFd) }
        throw IOException("stderr redirection failed: $err")
      }
      redirected = true
      CloseFd(writerFd)
      if isWin {
        let h = GetOsHandle(2)
        if (savedFlags & 1u) == 0u && SetHandleInfo(h, 1u, 0u) == 0 {
          FailPInvoke("Cannot preserve stderr inheritance")
        }
        let _ = SetStdHandle(-12, h)
      }
      let state = StderrDrain()
      capture = state
      let rd = readerFd
      let sv = savedFd
      let h = savedHandle
      let t = Thread(() -> Drain(state, rd, sv, h))
      t.IsBackground = true
      t.Start()
    } catch (e Exception) {
      if redirected { RestoreStderr() }
      if readerFd >= 0 { CloseFd(readerFd) }
      capture?.Done.Dispose()
      capture = nil
      RestoreHandleFlags()
      Line("Vulkan loader stderr capture unavailable: " + e.Message)
      if savedFd >= 0 { CloseFd(savedFd) }
      savedFd = -1
    }
  }

  private func Drain(state StderrDrain, reader int32, saved int32, handle nint) {
    var pin GCHandle
    let isWin = OperatingSystem.IsWindows()
    try {
      let bytes = [4096]uint8
      pin = GCHandle.Alloc(bytes, GCHandleType.Pinned)
      let buf = pin.AddrOfPinnedObject()
      while true {
        let n = isWin ? WinRead(reader, buf, 4096u) : int32(UnixRead(reader, buf, nuint(4096)))
        if n == 0 { break }
        if n < 0 {
          if Marshal.GetLastPInvokeError() == 4 { continue }
          break
        }
        let keep = Math.Min(n, state.Bytes.Length - state.Length)
        if keep > 0 {
          Array.Copy(bytes, 0, state.Bytes, state.Length, keep)
          Volatile.Write(ref state.Length, state.Length + keep)
        }
        var off = 0
        while off < n {
          var written = 0
          if saved >= 0 {
            written = isWin ? WinWrite(saved, buf + nint(off), uint32(n - off))
              : int32(UnixWrite(saved, buf + nint(off), nuint(n - off)))
          } else if isWin && handle != nint(0) && handle != nint(-1) {
            if WriteFile(handle, buf + nint(off), uint32(n - off), out var copied, nint(0)) != 0 {
              written = int32(copied)
            }
          }
          if written <= 0 { break }
          off += written
        }
      }
    } catch (_ Exception) { } finally {
      if pin.IsAllocated { pin.Free() }
      CloseFd(reader)
      state.Done.Set()
      ReleaseDrain(state, saved)
    }
  }

  private func ReleaseDrain(state StderrDrain, saved int32) {
    if Interlocked.Decrement(ref state.Owners) == 0 {
      if saved >= 0 { CloseFd(saved) }
      state.Done.Dispose()
    }
  }

  internal func StopCapture() {
    guard let state = capture else { return }
    let _ = OperatingSystem.IsWindows() ? WinFlush(nint(0)) : UnixFlush(nint(0))
    RestoreStderr()
    RestoreHandleFlags()
    state.Done.Wait(250)
    ReleaseDrain(state, savedFd)
    savedFd = -1
    capture = nil
    let len = Volatile.Read(in state.Length)
    Line("Vulkan loader stderr (first 4 KiB):")
    Line(len == 0 ? "  <no messages>" : Encoding.UTF8.GetString(state.Bytes, 0, len))
  }

  private func DupToStderr(src int32) int32 ->
    OperatingSystem.IsWindows() ? WinDup2(src, 2)
      : (OperatingSystem.IsLinux() && !stderrInherits ? LinuxDup3(src, 2, 0x80000) : UnixDup2(src, 2))

  private func RestoreStderr() {
    if savedFd >= 0 {
      if DupToStderr(savedFd) >= 0 && OperatingSystem.IsWindows() && !stderrInherits {
        let _ = SetHandleInfo(GetOsHandle(2), 1u, 0u)
      }
    } else { CloseFd(2) }
    if OperatingSystem.IsWindows() { let _ = SetStdHandle(-12, savedHandle) }
  }

  private func RestoreHandleFlags() {
    if !protectedHandle { return }
    let _ = SetHandleInfo(savedHandle, 2u, savedFlags & 2u)
    protectedHandle = false
  }
}
