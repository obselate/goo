package Goo

import Microsoft.Win32
import System
import System.Collections.Generic
import System.Diagnostics
import System.IO
import System.Reflection
import System.Runtime.InteropServices
import System.Security.Cryptography
import System.Text
import System.Threading

internal unsafe partial class VulkanStartupReport {
    private const MaxCharacters int32 = 20000
    private let text StringBuilder = StringBuilder()
    private let payloads HashSet[string] = HashSet[string](StringComparer.Ordinal)
    private var fallback bool
    private var explicitDrivers bool
    private var selected string = "none"
    private var truncated bool

    shared {
        internal var Current VulkanStartupReport?
        private var lastPath string?
        private var writeError string?
        private var reportGate object?

        private prop Gate object {
            get {
                if let ready = reportGate {
                    return ready
                }
                let created = Object()
                return Interlocked.CompareExchange(ref reportGate, created, nil) ?? created
            }
        }

        private func VulkanVersion(value uint32) string ->
        (value >> 22).ToString() + "." + ((value >> 12) & 1023u).ToString() + "." + (value & 4095u).ToString()

        internal func Begin() bool {
            let sync = Gate
            Monitor.Enter(sync)
            if Current != nil {
                Monitor.Exit(sync)
                return false
            }
            try {
                let report = VulkanStartupReport()
                Current = report
                report.Header()
                report.Attempt("initial")
                return true
            } catch (error Exception) {
                writeError = error.GetType().Name + ": " + error.Message
                try {
                    Current?.StopCapture()
                } catch (cleanup Exception) { }
                Current = nil
                Monitor.Exit(sync)
                return false
            }
        }

        internal func Finish(error Exception? = nil) {
            if !Monitor.IsEntered(Gate) {
                return
            }
            guard let report = Current else {
                return
            }
            try {
                report.StopCapture()
                if let failure = error {
                    report.Exception(failure)
                }
                report.Line("Selected device: " + report.selected)
                report.Line(
                    "Outcome: " + if error != nil {
                        "failed"
                    } else if report.fallback {
                        "software fallback succeeded (info)"
                    } else if report.explicitDrivers {
                        "explicit driver startup succeeded (info)"
                    } else {
                        "succeeded"
                    }
                )
                if error != nil || report.fallback || report.explicitDrivers {
                    report.LoadedPayloads()
                    report.Save()
                }
            } catch (failure Exception) {
                writeError = failure.Message
            } finally {
                Current = nil
                Monitor.Exit(Gate)
            }
        }

        internal func FailureMessage(message string) string {
            if let path = lastPath {
                return message + "\nStartup graphics report: " + path
            }
            return if writeError != nil {
                message + "\nStartup graphics report could not be written: " + writeError
            } else {
                message
            }
        }

        private const WinRemoteSessionMetric int32 = 0x1000
        private const DxgiErrorNotFound int32 = -2005270526

        private func Read(path string) string {
            try {
                using let reader = File.OpenText(path)
                let buffer = [2048]char
                let count = reader.ReadBlock(buffer, 0, buffer.Length)
                return String(buffer, 0, count).Trim()
            } catch (error Exception) {
                return "<unavailable: " + error.Message + ">"
            }
        }

        private func ReleaseCom(value nint) {
            let release = cast[unmanaged[Stdcall](nint) -> uint32](
                Marshal.ReadIntPtr(Marshal.ReadIntPtr(value), 2 * nint.Size)
            )
            release(value)
        }

        @DllImport("dxgi.dll", EntryPoint: "CreateDXGIFactory1")
        private func CreateDxgiFactory(identifier *Guid, factory *nint) int32;

        @DllImport("user32.dll") private func GetSystemMetrics(index int32) int32;
    }

    private func Line(value string) {
        let remaining = MaxCharacters - text.Length
        if remaining <= 0 {
            truncated = true
            return
        }
        text.AppendLine(
            if value.Length < remaining - 1 {
                value
            } else {
                truncated = true
                value.Substring(0, Math.Max(0, remaining - 1))
            }
        )
    }

    private func Header() {
        lastPath = nil
        writeError = nil
        Line("Goo startup graphics report")
        Line("UTC: " + DateTimeOffset.UtcNow.ToString("O"))
        Line("Application: " + (Assembly.GetEntryAssembly()?.GetName().Name ?? "application"))
        Line("Application version: " + (Assembly.GetEntryAssembly()?.GetName().Version?.ToString() ?? "unknown"))
        Line("Executable: " + (Environment.ProcessPath ?? "unknown"))
        Line("Application directory: " + AppContext.BaseDirectory)
        Line("Goo version: " + (typeof(VulkanDrivers).Assembly.GetName().Version?.ToString() ?? "unknown"))
        Line("OS: " + RuntimeInformation.OSDescription)
        Line("OS version/build: " + Environment.OSVersion.Version.ToString())
        Line(
            "Architecture: OS=" + RuntimeInformation.OSArchitecture.ToString()
            + " process=" + RuntimeInformation.ProcessArchitecture.ToString()
        )
        Line("Preflight: https://github.com/obselate/goo/blob/main/docs/platform-preflight.md")
        Line("VulkanDiagnostics.Enabled=" + VulkanDiagnostics.Enabled.ToString())
        Line(
            "VulkanDrivers.StartupReportPath=" + if VulkanDiagnostics.StartupReportPath == nil {
                "<disabled>"
            } else if VulkanDiagnostics.StartupReportPath == "" {
                "<default>"
            } else {
                VulkanDiagnostics.StartupReportPath!!
            }
        )
        Line("Environment (before diagnostics overrides):")
        for name in[]string{
            "VK_DRIVER_FILES",
            "VK_ICD_FILENAMES",
            "VK_ADD_DRIVER_FILES",
            "VK_LOADER_DRIVERS_SELECT",
            "VK_LOADER_DRIVERS_DISABLE",
            "VK_INSTANCE_LAYERS",
            "VK_LAYER_PATH",
            "VK_LOADER_LAYERS_ENABLE",
            "VK_LOADER_LAYERS_DISABLE",
            "VK_LOADER_DEBUG",
            "VK_LOADER_DEVICE_SELECT",
            "SDL_VULKAN_LIBRARY",
            "SDL_VIDEODRIVER",
            "LD_LIBRARY_PATH",
            "LD_PRELOAD",
            "XDG_SESSION_TYPE",
            "WAYLAND_DISPLAY",
            "XDG_RUNTIME_DIR",
            "DRI_PRIME",
            "MESA_VK_DEVICE_SELECT",
            "MESA_VK_DEVICE_SELECT_FORCE_DEFAULT_DEVICE",
            "__NV_PRIME_RENDER_OFFLOAD",
            "__VK_LAYER_NV_optimus"
        } {
            Line("  " + name + "=" + (Environment.GetEnvironmentVariable(name) ?? "<unset>"))
        }
        Platform()
    }

    private func Attempt(name string) {
        Line("")
        Line("Attempt: " + name + " at " + DateTimeOffset.UtcNow.ToString("O"))
        let drivers = VulkanDrivers.Direct
        let exclusive = VulkanDrivers.Exclusive
        explicitDrivers = explicitDrivers || drivers.Length != 0 || exclusive
        Line("VulkanDrivers.Exclusive=" + exclusive.ToString())
        Line(
            "VulkanDrivers.Direct=" + if drivers.Length == 0 {
                "<empty>"
            } else {
                string.Join(", ", drivers)
            }
        )
        Line("Renderer preference: " + RendererSelection.Preference.ToString())
        Line(
            "Automatic software fallback: " + if VulkanDrivers.ExplicitlyConfigured {
                "disabled by explicit driver settings"
            } else if RendererSelection.Preference != RendererPreference.Automatic {
                "disabled by renderer preference"
            } else {
                "enabled (built-in software renderer)"
            }
        )
        Line(
            "Fallback reason: " + if RendererSelection.SoftwareReason == "" {
                "<none>"
            } else {
                RendererSelection.SoftwareReason
            }
        )
        Line("VK_LOADER_DEBUG=" + (Environment.GetEnvironmentVariable("VK_LOADER_DEBUG") ?? "<unset>"))
        StartCapture()
    }

    internal func Fallback(error Exception) {
        StopCapture()
        Exception(error)
        Line("Fallback reason: " + error.Message)
        Line("Selected device: " + selected)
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

    internal func Device(facts VulkanSharedDeviceFacts) {
        selected = facts.DeviceName + " vendor=0x" + facts.VendorId.ToString("x4")
        + " device=0x" + facts.DeviceId.ToString("x4") + " driver=" + facts.DriverVersion.ToString()
        + " Vulkan=" + VulkanVersion(facts.ApiVersion)
    }

    internal func Adapter(properties *VkPhysicalDeviceProperties) {
        Line(
            "Vulkan adapter: " + (Marshal.PtrToStringUTF8(nint(&properties[0].deviceName[0])) ?? "unknown")
            + " vendor=0x" + properties[0].vendorID.ToString("x4") + " device=0x" + properties[0].deviceID.ToString(
                "x4"
            )
            + " driver(raw)=" + properties[0].driverVersion.ToString() +
                " Vulkan=" +
                VulkanVersion(properties[0].apiVersion)
        )
    }

    internal func Exception(error Exception) {
        Line(
            "Exception: " + (error.GetType().FullName ?? error.GetType().Name)
            + " HResult=0x" + error.HResult.ToString("x8") + ": " + error.Message
        )
        if error is AggregateException aggregate {
            for inner in aggregate.InnerExceptions {
                Exception(inner)
            }
        } else if let inner = error.InnerException {
            Exception(inner)
        }
    }

    internal func Payload(path string) {
        if !payloads.Add(path) {
            return
        }
        try {
            using let file = File.OpenRead(path)
            Line(
                "Native payload: " + Path.GetFullPath(path) + " bytes=" + file.Length.ToString()
                + " SHA-256=" + Convert.ToHexString(SHA256.HashData(file))
            )
        } catch (error Exception) {
            Line("Native payload: " + path + " unavailable: " + error.Message)
        }
    }

    private func LoadedPayloads() {
        if let executable = Environment.ProcessPath {
            Payload(executable)
        }
        try {
            using let process = Process.GetCurrentProcess()
            for module ProcessModule in process.Modules {
                let path = module.FileName
                if path.Contains("vulkan", StringComparison.OrdinalIgnoreCase)
                || path.Contains("MoltenVK", StringComparison.OrdinalIgnoreCase)
                || path.Contains("SDL", StringComparison.OrdinalIgnoreCase) {
                    Payload(path)
                }
            }
        } catch (error Exception) {
            Line("Loaded native module inventory unavailable: " + error.Message)
        }
    }

    private func Save() {
        let app = Path.GetFileName(Assembly.GetEntryAssembly()?.GetName().Name ?? "application")
        let configured = VulkanDrivers.StartupReportPath
        let temporary = Path.Combine(Path.GetTempPath(), "Goo", app, "startup-graphics.log")
        let data = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)
        let preferred = if string.IsNullOrEmpty(configured) {
            if data == "" {
                temporary
            } else {
                Path.Combine(data, "Goo", app, "startup-graphics.log")
            }
        } else {
            configured
        }
        for path in[]string{preferred, temporary} {
            try {
                let resolved = Path.GetFullPath(path)
                Directory.CreateDirectory(Path.GetDirectoryName(resolved)!!)
                let content = text.ToString() +
                    (
                    if truncated {
                        "\n[Report truncated to fit 64 KiB]\n"
                    } else {
                        ""
                    }
                )
                File.WriteAllText(resolved, content, UTF8Encoding(false))
                lastPath = resolved
                VulkanDrivers.SetStartupReportPath(resolved)
                writeError = nil
                return
            } catch (error Exception) {
                writeError = path + ": " + error.Message
            }
        }
    }

    private func Platform() {
        Line("")
        Line("Platform and adapters:")
        try {
            if OperatingSystem.IsWindows() {
                WindowsPlatform()
            } else if OperatingSystem.IsLinux() {
                Line("OS release: " + Read("/etc/os-release"))
                Line(
                    "Remote session: SSH=" +
                        (!string.IsNullOrEmpty(Environment.GetEnvironmentVariable("SSH_CONNECTION"))).ToString()
                    + " XRDP_SESSION=" + (Environment.GetEnvironmentVariable("XRDP_SESSION") ?? "<unset>")
                )
                let machine = Read("/sys/class/dmi/id/sys_vendor") + " / " + Read("/sys/class/dmi/id/product_name")
                Machine(machine)
                if Directory.Exists("/sys/class/drm") {
                    for card in Directory.EnumerateDirectories("/sys/class/drm", "card*") {
                        let device = Path.Combine(card, "device")
                        if !File.Exists(Path.Combine(device, "vendor")) { continue }
                        let driver = Directory.ResolveLinkTarget(Path.Combine(device, "driver"), true)?.Name ?? "unknown"
                        Line(
                            "Adapter: " + Path.GetFileName(card) + " vendor=" + Read(Path.Combine(device, "vendor"))
                            + " device=" + Read(Path.Combine(device, "device")) + " driver=" + driver
                            + " version=" + Read("/sys/module/" + driver + "/version")
                            + " driver date=<not exposed by sysfs>"
                        )
                    }
                }
                Line("Kernel driver build: " + Read("/proc/version"))
            } else {
                Line(
                    "Remote session: SSH=" +
                        (!string.IsNullOrEmpty(Environment.GetEnvironmentVariable("SSH_CONNECTION"))).ToString()
                )
                Line("VM and OS adapter inventory: not exposed by this platform. See Vulkan device records.")
            }
        } catch (error Exception) {
            Line("Platform inventory unavailable: " + error.Message)
        }
    }

    private func WindowsPlatform() {
        using let os = Registry.LocalMachine.OpenSubKey("SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion")
        Line(
            "Windows caption: " + (os?.GetValue("ProductName")?.ToString() ?? "unknown")
            + " version=" + (os?.GetValue("DisplayVersion")?.ToString() ?? "unknown")
            + " build=" + (os?.GetValue("CurrentBuildNumber")?.ToString() ?? "unknown")
            + "." + (os?.GetValue("UBR")?.ToString() ?? "unknown")
        )
        Line("Remote session: SM_REMOTESESSION=" + GetSystemMetrics(WinRemoteSessionMetric).ToString())
        using let bios = Registry.LocalMachine.OpenSubKey("HARDWARE\\DESCRIPTION\\System\\BIOS")
        Machine(
            (bios?.GetValue("SystemManufacturer")?.ToString() ?? "unknown")
            + " / " + (bios?.GetValue("SystemProductName")?.ToString() ?? "unknown")
        )
        var factory nint
        var identifier = Guid("770aae78-f26f-4dba-a829-253c83d1b387")
        let created = CreateDxgiFactory(&identifier, &factory)
        if created < 0 {
            Line("DXGI enumeration failed: HRESULT=" + created.ToString("x8"))
            return
        }
        try {
            let enumerate = cast[unmanaged[Stdcall](nint, uint32, *nint) -> int32](
                Marshal.ReadIntPtr(Marshal.ReadIntPtr(factory), 12 * nint.Size)
            )
            for index in 0 ... 64 {
                var adapter nint
                let result = enumerate(factory, uint32(index), &adapter)
                if result == DxgiErrorNotFound { break }
                if result < 0 {
                    Line("DXGI adapter enumeration failed: HRESULT=" + result.ToString("x8"))
                    break
                }
                try {
                    let describe = cast[unmanaged[Stdcall](nint, *uint8) -> int32](
                        Marshal.ReadIntPtr(Marshal.ReadIntPtr(adapter), 10 * nint.Size)
                    )
                    let description *uint8 = stackalloc[320]uint8
                    if describe(adapter, description) < 0 { continue }
                    let vendor = Marshal.ReadInt32(nint(description), 256).ToString("x4")
                    let device = Marshal.ReadInt32(nint(description), 260).ToString("x4")
                    Line(
                        "DXGI adapter: " + (Marshal.PtrToStringUni(nint(description)) ?? "unknown")
                        + " vendor=0x" + vendor + " device=0x" + device
                    )
                    WindowsDriver(vendor, device)
                } finally {
                    ReleaseCom(adapter)
                }
            }
        } finally {
            ReleaseCom(factory)
        }
    }

    private func WindowsDriver(vendor string, device string) {
        using let adapters = Registry.LocalMachine.OpenSubKey(
            "SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}"
        )
        if let keys = adapters?.GetSubKeyNames() {
            for name in keys {
                using let driver = adapters?.OpenSubKey(name)
                let match = driver?.GetValue("MatchingDeviceId")?.ToString() ?? ""
                if !match.Contains("ven_" + vendor, StringComparison.OrdinalIgnoreCase)
                || !match.Contains("dev_" + device, StringComparison.OrdinalIgnoreCase) {
                    continue
                }
                Line(
                    "  Driver: " + (driver?.GetValue("ProviderName")?.ToString() ?? "unknown")
                    + " version=" + (driver?.GetValue("DriverVersion")?.ToString() ?? "unknown")
                    + " date=" + (driver?.GetValue("DriverDate")?.ToString() ?? "unknown")
                )
                return
            }
        }
        Line("  Driver version/date: unavailable in display adapter registry")
    }

    private func Machine(name string) {
        Line("System manufacturer/model: " + name)
        for marker in[]string{"virtual", "vmware", "kvm", "qemu", "xen", "parallels", "bhyve"} {
            if name.Contains(marker, StringComparison.OrdinalIgnoreCase) {
                Line("VM detection: detected from system manufacturer/model")
                return
            }
        }
        Line("VM detection: not detected from system manufacturer/model")
    }
}
