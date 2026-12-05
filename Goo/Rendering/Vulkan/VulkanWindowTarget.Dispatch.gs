package Goo

internal unsafe partial class VulkanWindowTarget {
  private func ResolveGlobalProc(nativeInstance VkInstance, name string) nint
  -> VulkanDeviceBootstrap.ResolveGlobalProc(getProcAddress, nativeInstance, name)

  private func ResolveDeviceProc(name string) nint
  -> VulkanDeviceBootstrap.ResolveDeviceProc(instanceDispatch, device, name)

  private func ExtensionNameEquals(property * VkExtensionProperties, expected string) bool
  -> VulkanDeviceBootstrap.ExtensionNameEquals(property, expected)

  private func LoadDeviceDispatch() {
    VulkanDeviceBootstrap.LoadDeviceDispatch(
      instanceDispatch,
      device,
      deviceCapabilities.ExternalInfo,
      diagnostics != nil,
      out dispatch,
      out deviceDestroyAvailable,
      out deviceWaitIdleAddress,
      deviceCapabilities.SwapchainSupported)
  }

  private func LoadTimestampDispatch() {
    VulkanDeviceBootstrap.LoadTimestampDispatch(instanceDispatch, device, ref dispatch)
  }
}
