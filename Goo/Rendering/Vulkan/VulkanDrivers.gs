package Goo

import System
import System.Collections.Generic
import System.IO
import System.Runtime.InteropServices

/// Configures additional Vulkan drivers for the process.
/// Explicit Direct or Exclusive settings disable automatic fallback to the built-in software renderer.
internal shared class VulkanDrivers {
  private let gate object = Object()
  private var direct []string = []string{}
  private var procedures []nint = []nint{}
  private var frozen bool
  private var exclusive bool
  private var configured bool

  /// Gets or sets the optional startup graphics report path. Set an empty string for the per-app default, or nil to disable.
  /// The default is disabled.
  internal prop StartupReportPath string? {
    get { lock gate { return VulkanDiagnostics.StartupReportPath } }
    set {
      lock gate {
        if frozen { throw InvalidOperationException("Startup graphics reports must be configured before Vulkan is loaded.") }
        VulkanDiagnostics.ConfigureStartupReport(value)
      }
    }
  }

  internal func SetStartupReportPath(path string) {
    lock gate { VulkanDiagnostics.StartupReportPath = path }
  }

  /// Gets or sets driver library paths loaded on Windows or Linux, alongside system drivers unless Exclusive is true.
  /// Set this before opening the first window. Paths are copied and are never read from the environment.
  internal prop Direct IReadOnlyList[string] {
    get { lock gate { return Array.AsReadOnly((direct.Clone() as []string)!!) } }
    set {
      if Object.ReferenceEquals(value, nil) { throw ArgumentNullException("value") }
      lock gate {
        if !OperatingSystem.IsWindows() && !OperatingSystem.IsLinux() { throw PlatformNotSupportedException("Direct Vulkan drivers require Windows or Linux.") }
        if frozen { throw InvalidOperationException("Vulkan drivers must be configured before Vulkan is loaded.") }
        let copy = [value.Count]string
        for i in 0 ... value.Count { copy[i] = value[i] }
        direct = copy
        configured = true
      }
    }
  }

  /// Gets or sets whether only Direct drivers are enumerated on Windows or Linux.
  /// Set this before opening the first window. The default is false.
  internal prop Exclusive bool {
    get { lock gate { return exclusive } }
    set {
      lock gate {
        if !OperatingSystem.IsWindows() && !OperatingSystem.IsLinux() { throw PlatformNotSupportedException("Direct Vulkan drivers require Windows or Linux.") }
        if frozen { throw InvalidOperationException("Vulkan drivers must be configured before Vulkan is loaded.") }
        exclusive = value
        configured = true
      }
    }
  }

  internal prop Enabled bool { get { lock gate { return direct.Length != 0 } } }
  internal prop ExplicitlyConfigured bool { get { lock gate { return configured } } }
  internal prop ManualLoader bool { get { lock gate { return direct.Length != 0 } } }

  internal func Freeze() {
    lock gate { frozen = true }
  }

  internal func Load() []nint {
    lock gate {
      frozen = true
      if procedures.Length != 0 || direct.Length == 0 { return procedures }
      let loaded = [direct.Length]nint
      for index in 0 ... direct.Length {
        let path = direct[index]
        try {
          let library = if VulkanDiagnostics.StartupReportEnabled { VulkanStartupReport.Load(path) } else { NativeLibrary.Load(path) }
          loaded[index] = NativeLibrary.GetExport(library, "vk_icdGetInstanceProcAddr")
        } catch (error Exception) {
          throw InvalidOperationException("Cannot load direct Vulkan driver '" + path + "' and its vk_icdGetInstanceProcAddr export.", error)
        }
      }
      procedures = loaded
      return procedures
    }
  }
}
