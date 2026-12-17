package Goo

import System
import System.Collections.Generic
import System.IO
import System.Runtime.InteropServices

internal shared class VulkanDrivers {
  private let gate object = Object()
  private var direct []string = []string{}
  private var procedures []nint = []nint{}
  private var frozen bool
  private var exclusive bool
  private var configured bool

  private func EnsureDriverMutable() {
    if !OperatingSystem.IsWindows() && !OperatingSystem.IsLinux() {
      throw PlatformNotSupportedException("Direct Vulkan drivers require Windows or Linux.")
    }
    if frozen {
      throw InvalidOperationException("Vulkan drivers must be configured before Vulkan is loaded.")
    }
  }

  internal prop StartupReportPath string? {
    get { lock gate { return VulkanDiagnostics.StartupReportPath } }
    set {
      lock gate {
        if frozen {
          throw InvalidOperationException("Startup graphics reports must be configured before Vulkan is loaded.")
        }
        VulkanDiagnostics.ConfigureStartupReport(value)
      }
    }
  }

  internal func SetStartupReportPath(path string) {
    lock gate { VulkanDiagnostics.StartupReportPath = path }
  }

  internal prop Direct IReadOnlyList[string] {
    get { lock gate { return Array.AsReadOnly((direct.Clone() as []string)!!) } }
    set {
      if Object.ReferenceEquals(value, nil) { throw ArgumentNullException("value") }
      lock gate {
        EnsureDriverMutable()
        let copy = [value.Count]string
        for i in 0 ... value.Count { copy[i] = value[i] }
        direct = copy
        configured = true
      }
    }
  }

  internal prop Exclusive bool {
    get { lock gate { return exclusive } }
    set {
      lock gate {
        EnsureDriverMutable()
        exclusive = value
        configured = true
      }
    }
  }

  internal prop Enabled bool { get { lock gate { return direct.Length != 0 } } }
  internal prop ExplicitlyConfigured bool { get { lock gate { return configured } } }
  internal prop ManualLoader bool { get { lock gate { return direct.Length != 0 } } }

  internal func Freeze() { lock gate { frozen = true } }

  internal func Load() []nint {
    lock gate {
      frozen = true
      if procedures.Length != 0 || direct.Length == 0 { return procedures }
      let loaded = [direct.Length]nint
      for i in 0 ... direct.Length {
        let path = direct[i]
        try {
          let lib = if VulkanDiagnostics.StartupReportEnabled { VulkanStartupReport.Load(path) }
            else { NativeLibrary.Load(path) }
          loaded[i] = NativeLibrary.GetExport(lib, "vk_icdGetInstanceProcAddr")
        } catch (error Exception) {
          throw InvalidOperationException(
            "Cannot load direct Vulkan driver '$path' and its vk_icdGetInstanceProcAddr export.", error)
        }
      }
      procedures = loaded
      return procedures
    }
  }
}

internal interface VulkanSurfaceHost {
  prop LogicalWidth int32 { get; }
  prop LogicalHeight int32 { get; }
  prop FramebufferWidth int32 { get; }
  prop FramebufferHeight int32 { get; }
  prop Transparent bool { get; }
  prop VSync bool { get; }
  prop WindowHandle nint { get; }
  prop WindowsPresentationHandle nint { get; }
  prop PreferRequestedFramebufferExtent bool { get; }
  prop AllowInheritedCompositeAlpha bool { get; }
  prop HasPresentationSurface bool { get; }
  prop IsPopup bool { get; }
  prop PreferMinimumSwapchainImageCount bool { get; }
  prop IsPresentationUnavailable bool { get; }

  func Wake();
  func RefreshDisplayPacing(reset bool);
  func DeferFirstShow() bool;
  func IsPresentationFrameReady() bool;
  func PresentationGeometryVersion() uint64;
  func PresentationGeometryMatches(version uint64, extent VkExtent2D) bool;
  func PrepareFirstPresent() bool;
  func PrepareNativePresent();
  func FinishNativePresent(committed bool);
  func LoadVulkanLibrary() bool;
  func RetainVulkanLibrary() Action;
  func GetVulkanGetInstanceProcAddr() nint;
  func UnloadVulkanLibrary();
  func GetVulkanInstanceExtensions() []string;
  func CreateVulkanSurface(instance nint, out surface uint64) bool;
  func DestroyVulkanSurface(instance nint, surface uint64);
}

internal sealed class VulkanHeadlessHost : VulkanSurfaceHost {
  private var library nint
  private var loaderRefs int32
  private let extensions []string

  internal init(extensions ([]string)? = nil) {
    this.extensions = extensions ?? []string{"VK_KHR_surface"}
  }

  public prop LogicalWidth int32 { get -> 1 }
  public prop LogicalHeight int32 { get -> 1 }
  public prop FramebufferWidth int32 { get -> 1 }
  public prop FramebufferHeight int32 { get -> 1 }
  public prop Transparent bool { get -> false }
  public prop VSync bool { get -> false }
  public prop WindowHandle nint { get -> nint(0) }
  public prop WindowsPresentationHandle nint { get -> nint(0) }
  public prop PreferRequestedFramebufferExtent bool { get -> false }
  public prop AllowInheritedCompositeAlpha bool { get -> false }
  public prop HasPresentationSurface bool { get -> false }
  public prop IsPopup bool { get -> false }
  public prop PreferMinimumSwapchainImageCount bool { get -> false }
  public prop IsPresentationUnavailable bool { get -> false }

  public func Wake() { }
  public func RefreshDisplayPacing(reset bool) { }
  public func DeferFirstShow() bool -> false
  public func IsPresentationFrameReady() bool -> true
  public func PresentationGeometryVersion() uint64 -> 0uL
  public func PresentationGeometryMatches(version uint64, extent VkExtent2D) bool -> true
  public func PrepareFirstPresent() bool -> true
  public func PrepareNativePresent() { }
  public func FinishNativePresent(committed bool) { }
  public func GetVulkanInstanceExtensions() []string -> extensions
  public func DestroyVulkanSurface(instance nint, surface uint64) { }

  public func LoadVulkanLibrary() bool {
    let name = if OperatingSystem.IsWindows() { "vulkan-1.dll" }
      else if OperatingSystem.IsMacOS() { "libMoltenVK.dylib" }
      else { "libvulkan.so.1" }
    let local = Path.Combine(AppContext.BaseDirectory, name)
    let ok = VulkanDiagnostics.StartupReportEnabled
      ? (VulkanStartupReport.TryLoad(local, out library)
        || VulkanStartupReport.TryLoad(name, out library))
      : (NativeLibrary.TryLoad(local, out library) || NativeLibrary.TryLoad(name, out library))
    if ok { loaderRefs = 1 }
    return ok
  }

  public func RetainVulkanLibrary() Action {
    loaderRefs++
    return () -> UnloadVulkanLibrary()
  }

  public func GetVulkanGetInstanceProcAddr() nint ->
    NativeLibrary.GetExport(library, "vkGetInstanceProcAddr")

  public func UnloadVulkanLibrary() {
    loaderRefs--
    if loaderRefs > 0 || library == nint(0) { return }
    NativeLibrary.Free(library)
    library = nint(0)
  }

  public func CreateVulkanSurface(instance nint, out surface uint64) bool {
    surface = 0uL
    return false
  }
}
