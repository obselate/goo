package Goo

import System
import System.IO
import System.Runtime.InteropServices

internal sealed class VulkanHeadlessHost : VulkanSurfaceHost {
    private var library nint
    private var loaderReferences int32
    private let extensions []string

    internal init(extensions ([]string)? = nil) {
        this.extensions = extensions ?? []string{"VK_KHR_surface"}
    }

    public prop LogicalWidth int32 {
        get -> 1
    }
    public prop LogicalHeight int32 {
        get -> 1
    }
    public prop FramebufferWidth int32 {
        get -> 1
    }
    public prop FramebufferHeight int32 {
        get -> 1
    }
    public prop Transparent bool {
        get -> false
    }
    public prop VSync bool {
        get -> false
    }
    public prop WindowHandle nint {
        get -> nint(0)
    }
    public prop WindowsPresentationHandle nint {
        get -> nint(0)
    }
    public prop PreferRequestedFramebufferExtent bool {
        get -> false
    }
    public prop AllowInheritedCompositeAlpha bool {
        get -> false
    }
    public prop HasPresentationSurface bool {
        get -> false
    }
    public prop SupportsSoftwareFallback bool {
        get -> false
    }
    public prop IsLayerWindow bool {
        get -> false
    }
    public prop IsPopup bool {
        get -> false
    }
    public prop PreferMinimumSwapchainImageCount bool {
        get -> false
    }
    public prop UsesStillImage bool {
        get -> false
    }
    public prop IsPresentationUnavailable bool {
        get -> false
    }
    public func Wake() { }

    public func RefreshDisplayPacing(reset bool) { }

    public func DeferFirstShow() bool -> false
    public func IsPresentationFrameReady() bool -> true
    public func PresentationGeometryVersion() uint64 -> 0uL
    public func PresentationGeometryMatches(version uint64, extent VkExtent2D) bool -> true
    public func PrepareFirstPresent() bool -> true
    public func PreparePresentLock() { }
    public func CancelPresentLock() { }
    public func PrepareNativePresent() { }
    public func FinishNativePresent(committed bool) { }

    public func LoadVulkanLibrary() bool {
        let name = if OperatingSystem.IsWindows() {
            "vulkan-1.dll"
        } else if OperatingSystem.IsMacOS() {
            "libMoltenVK.dylib"
        } else {
            "libvulkan.so.1"
        }
        let local = Path.Combine(AppContext.BaseDirectory, name)
        let loaded = if VulkanDiagnostics.StartupReportEnabled {
            VulkanStartupReport.TryLoad(local, out library) || VulkanStartupReport.TryLoad(name, out library)
        } else {
            NativeLibrary.TryLoad(local, out library) || NativeLibrary.TryLoad(name, out library)
        }
        if loaded { loaderReferences = 1 }
        return loaded
    }

    public func RetainVulkanLibrary() Action {
        loaderReferences++
        return () -> UnloadVulkanLibrary()
    }

    public func GetVulkanGetInstanceProcAddr() nint -> NativeLibrary.GetExport(library, "vkGetInstanceProcAddr")

    public func UnloadVulkanLibrary() {
        loaderReferences--
        if loaderReferences > 0 { return }
        if library != nint(0) {
            NativeLibrary.Free(library)
            library = nint(0)
        }
    }

    public func GetVulkanInstanceExtensions() []string -> extensions

    public func CreateVulkanSurface(instance nint, out surface uint64) bool {
        surface = 0uL
        return false
    }

    public func DestroyVulkanSurface(instance nint, surface uint64) { }
}
