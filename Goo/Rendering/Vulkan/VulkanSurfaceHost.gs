package Goo

import System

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
  prop SupportsSoftwareFallback bool { get; }
  prop IsLayerWindow bool { get; }
  prop IsPopup bool { get; }
  prop PreferMinimumSwapchainImageCount bool { get; }
  prop UsesStillImage bool { get; }
  prop IsPresentationUnavailable bool { get; }

  func Wake();
  func RefreshDisplayPacing(reset bool);
  func DeferFirstShow() bool;
  func IsPresentationFrameReady() bool;
  func PresentationGeometryVersion() uint64;
  func PresentationGeometryMatches(version uint64, extent VkExtent2D) bool;
  func PrepareFirstPresent() bool;
  func PreparePresentLock();
  func CancelPresentLock();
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
