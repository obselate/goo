package Goo

import System
import System.Collections.Generic
import System.Runtime.InteropServices

internal unsafe struct VulkanExternalExtensionInfo {
  internal const Memory uint32 = 1u
  internal const Semaphore uint32 = 2u
  internal const Dma uint32 = 4u
  internal const Modifier uint32 = 8u
  internal const Foreign uint32 = 16u
  internal const Android uint32 = 32u
  internal const Metal uint32 = 64u
  internal const Swizzle uint32 = 128u

  var Flags uint32
  internal func Has(flag uint32) bool -> (Flags & flag) != 0u
}

internal unsafe struct VulkanDeviceCapabilities {
  var SwapchainSupported bool
  var SwapchainMaintenanceVariant VulkanSwapchainMaintenanceVariant
  var PortabilitySubsetSupported bool
  var MemoryBudgetSupported bool
  var SwapchainMutableFormat bool
  var IncrementalPresent bool
  var ExternalInfo VulkanExternalExtensionInfo
}

internal unsafe data struct VulkanQueueSelection(
  GraphicsFamilyIndex uint32, GraphicsQueueCount uint32,
  PresentFamilyIndex uint32, TimestampValidBits uint32)
internal unsafe data struct VulkanSecondaryDeviceResult(
  Device VkDevice, Dispatch VkDeviceDispatch)

private unsafe struct vkFeatureChain {
  var F2 VkPhysicalDeviceFeatures2
  var F12 VkPhysicalDeviceVulkan12Features
  var F13 VkPhysicalDeviceVulkan13Features
  var Maint VkPhysicalDeviceSwapchainMaintenance1FeaturesEXT
  var Portability VkPhysicalDevicePortabilitySubsetFeaturesKHR
}

private unsafe func initFeatureChain(
  c *vkFeatureChain, caps VulkanDeviceCapabilities, on bool) {
  let f = on ? VkConstants.VK_TRUE : VkConstants.VK_FALSE
  c -> F2 = VkPhysicalDeviceFeatures2{
    sType: VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_FEATURES_2, pNext: *void(&c -> F12),
  }
  c -> F12 = VkPhysicalDeviceVulkan12Features{
    sType: VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_VULKAN_1_2_FEATURES,
    pNext: *void(&c -> F13), timelineSemaphore: f,
  }
  c -> F13 = VkPhysicalDeviceVulkan13Features{
    sType: VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_VULKAN_1_3_FEATURES,
    synchronization2: f, dynamicRendering: f, shaderDemoteToHelperInvocation: f,
  }
  c -> Maint = VkPhysicalDeviceSwapchainMaintenance1FeaturesEXT{
    sType: VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_SWAPCHAIN_MAINTENANCE_1_FEATURES_EXT,
    swapchainMaintenance1: f,
  }
  if caps.SwapchainMaintenanceVariant != VulkanSwapchainMaintenanceVariant.None { c -> F13.pNext = *void(&c -> Maint) }
  let swiz = on && caps.ExternalInfo.Has(VulkanExternalExtensionInfo.Swizzle)
  c -> Portability = VkPhysicalDevicePortabilitySubsetFeaturesKHR{
    sType: VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_PORTABILITY_SUBSET_FEATURES_KHR,
    pNext: c -> F13.pNext, imageViewFormatSwizzle: swiz ? VkConstants.VK_TRUE : VkConstants.VK_FALSE,
  }
  if caps.PortabilitySubsetSupported { c -> F13.pNext = *void(&c -> Portability) }
}

private unsafe func writeAscii(name string, dst *int8) bool {
  if name.Length == 0 || name.Length >= 128 { return false }
  for i in 0 ... name.Length {
    if name[i] > '\u007f' { return false }
    dst[i] = int8(name[i])
  }
  dst[name.Length] = int8(0)
  return true
}

private unsafe func tryLoadProc(
  inst VkInstanceDispatch, dev VkDevice, name string, dst *void) bool {
  let addr = VulkanDeviceBootstrap.ResolveDeviceProc(inst, dev, name)
  if addr == nint(0) { return false }
  (*nint(dst))[0] = addr
  return true
}

// G# steps *nint by 8 bytes even on 32-bit, which overruns the table. Index the slots directly
// again once https://github.com/DavidObando/gsharp/issues/6766 is fixed.
private unsafe func setProcSlot(slots *nint, i int32, addr nint) {
  (*nint(nint(slots) + nint(i * nint.Size)))[0] = addr
}

private unsafe func hasExt(exts []VkExtensionProperties, expected string) bool {
  fixed ptr *VkExtensionProperties = exts {
    for i in 0 ... exts.Length {
      if VulkanDeviceBootstrap.ExtensionNameEquals(ptr + i, expected) { return true }
    }
  }
  return false
}

private func addUnique(list List[string], name string) {
  if !list.Contains(name) { list.Add(name) }
}

private func trimBuf[T](buf []T, n int32) []T {
  if n == buf.Length { return buf }
  let r = [n]T
  Array.Copy(buf, r, n)
  return r
}

private unsafe func enumExts(
  instFn unmanaged[Cdecl](*int8, *uint32, *VkExtensionProperties) -> VkResult,
  devFn unmanaged[Cdecl](VkPhysicalDevice, *int8, *uint32, *VkExtensionProperties) -> VkResult,
  phys VkPhysicalDevice) []VkExtensionProperties {
  var n = 0u
  let isDev = phys != VkPhysicalDevice.Null
  var buf = Array.Empty[VkExtensionProperties]()
  while true {
    let r0 = isDev ? devFn(phys, nil, &n, nil) : instFn(nil, &n, nil)
    if r0 != VkConstants.VK_SUCCESS || n == 0u { return Array.Empty[VkExtensionProperties]() }
    if int32(n) > buf.Length { buf = [int32(n)]VkExtensionProperties }
    var r1 VkResult
    fixed p *VkExtensionProperties = buf {
      r1 = isDev ? devFn(phys, nil, &n, p) : instFn(nil, &n, p)
    }
    if r1 == VkConstants.VK_SUCCESS { return trimBuf(buf, int32(n)) }
    if r1 != VkConstants.VK_INCOMPLETE { return Array.Empty[VkExtensionProperties]() }
    n = 0u
  }
}

private unsafe func allocUtf8(names []string, out ptrs []VulkanWindowTargetExtensionPointer) []nint {
  let mem = [names.Length]nint
  ptrs = [names.Length]VulkanWindowTargetExtensionPointer
  try {
    for i in 0 ... names.Length {
      let p = Marshal.StringToCoTaskMemUTF8(names[i])
      mem[i] = p
      ptrs[i].Value = *int8(p)
    }
    return mem
  } catch (_ Exception) {
    freeUtf8(mem)
    rethrow
  }
}

private func freeUtf8(mem []nint) {
  for p in mem { if p != nint(0) { Marshal.FreeCoTaskMem(p) } }
}

private func platformExternalExts() [](uint32, string) ->
  if OperatingSystem.IsMacOS() {
    [](uint32, string){ (VulkanExternalExtensionInfo.Metal, "VK_EXT_metal_objects") }
  } else if OperatingSystem.IsWindows() {
    [](uint32, string){
      (VulkanExternalExtensionInfo.Memory, "VK_KHR_external_memory_win32"),
      (VulkanExternalExtensionInfo.Semaphore, "VK_KHR_external_semaphore_win32"),
    }
  } else if OperatingSystem.IsLinux() {
    [](uint32, string){
      (VulkanExternalExtensionInfo.Memory, "VK_KHR_external_memory_fd"),
      (VulkanExternalExtensionInfo.Semaphore, "VK_KHR_external_semaphore_fd"),
      (VulkanExternalExtensionInfo.Dma, "VK_EXT_external_memory_dma_buf"),
      (VulkanExternalExtensionInfo.Modifier, "VK_EXT_image_drm_format_modifier"),
      (VulkanExternalExtensionInfo.Foreign, "VK_EXT_queue_family_foreign"),
    }
  } else if OperatingSystem.IsAndroid() {
    [](uint32, string){
      (VulkanExternalExtensionInfo.Memory, "VK_KHR_external_memory_fd"),
      (VulkanExternalExtensionInfo.Semaphore, "VK_KHR_external_semaphore_fd"),
      (VulkanExternalExtensionInfo.Foreign, "VK_EXT_queue_family_foreign"),
      (VulkanExternalExtensionInfo.Android, "VK_ANDROID_external_memory_android_hardware_buffer"),
    }
  } else { Array.Empty[(uint32, string)]() }

private func addHeadlessSurfaceExts(avail []VkExtensionProperties, enabled List[string]) {
  if !hasExt(avail, VkConstants.VK_KHR_SURFACE_EXTENSION_NAME) { return }
  addUnique(enabled, VkConstants.VK_KHR_SURFACE_EXTENSION_NAME)
  let cands = if OperatingSystem.IsWindows() { []string{"VK_KHR_win32_surface"} }
    else if OperatingSystem.IsLinux() {
      []string{"VK_KHR_wayland_surface", "VK_KHR_xcb_surface", "VK_KHR_xlib_surface"}
    } else if OperatingSystem.IsMacOS() { []string{"VK_EXT_metal_surface", "VK_MVK_macos_surface"} }
    else if OperatingSystem.IsAndroid() { []string{"VK_KHR_android_surface"} }
    else { Array.Empty[string]() }
  for name in cands { if hasExt(avail, name) { addUnique(enabled, name) } }
}

private func testAtlasBytes(maxBytes uint64) uint64 {
  let b = VulkanTextAtlasSet.FixedPageBytesForTest
  return b >= 8192uL && b <= 1048576uL && b <= maxBytes ? b & ~7uL : 0uL
}

private func deviceRank(deviceType int32) int32 -> switch deviceType {
  case VkConstants.VK_PHYSICAL_DEVICE_TYPE_DISCRETE_GPU: 5
  case VkConstants.VK_PHYSICAL_DEVICE_TYPE_INTEGRATED_GPU: 4
  case VkConstants.VK_PHYSICAL_DEVICE_TYPE_VIRTUAL_GPU: 3
  case VkConstants.VK_PHYSICAL_DEVICE_TYPE_CPU: 1
  default: 2
}

private unsafe func resolveGlobalProc(getProc nint, inst VkInstance, name string) nint {
  guard let fn = getProc
    as (unmanaged[Cdecl](VkInstance, *int8) -> unmanaged[Cdecl]() -> void)? else {
    throw InvalidOperationException("Vulkan global proc lookup is invalid")
  }
  let utf8 *int8 = stackalloc[128]int8
  return writeAscii(name, utf8) ? ((fn(inst, utf8) as nint?) ?? nint(0)) : nint(0)
}

internal unsafe func vkTryDestroyInstance(getProc nint, inst VkInstance) bool {
  let fn = resolveGlobalProc(getProc, inst, "vkDestroyInstance")
    as (unmanaged[Cdecl](VkInstance, *VkAllocationCallbacks) -> void)?
  if fn == nil { return false }
  try { fn(inst, nil) } catch (_ Exception) { }
  return true
}

internal unsafe func vkTryDestroyDevice(getProc nint, inst VkInstance, dev VkDevice) bool {
  let fn = resolveGlobalProc(getProc, inst, "vkDestroyDevice")
    as (unmanaged[Cdecl](VkDevice, *VkAllocationCallbacks) -> void)?
  if fn == nil { return false }
  try { fn(dev, nil) } catch (_ Exception) { }
  return true
}

internal unsafe func vkCreateInstance(
  getProc nint, host VulkanSurfaceHost, diag VulkanDiagnostics?,
  acc VulkanObjectAccounting?, out maint VulkanSwapchainMaintenanceVariant, out debugUtils bool,
  out validation VulkanDiagnosticsValidation?, out enabledExts []string) VkInstance {
  let req = host.GetVulkanInstanceExtensions()
  vkCheck(!host.HasPresentationSurface || req.Length != 0, "Instance extensions unavailable")
  let drivers = VulkanDrivers.Load()
  vkCheck(!VulkanDrivers.Exclusive || drivers.Length != 0,
    "VulkanDrivers.Exclusive requires at least one driver in VulkanDrivers.Direct.")
  let enumFn = resolveGlobalProc(getProc, VkInstance.Null, "vkEnumerateInstanceExtensionProperties")
    as (unmanaged[Cdecl](*int8, *uint32, *VkExtensionProperties) -> VkResult)?
  let avail = enumFn != nil
    ? enumExts(enumFn, nil, VkPhysicalDevice.Null) : Array.Empty[VkExtensionProperties]()
  let direct = drivers.Length != 0 || VulkanDrivers.Exclusive
  let directExt = VkConstants.VK_LUNARG_DIRECT_DRIVER_LOADING_EXTENSION_NAME
  vkCheck(!direct || hasExt(avail, directExt),
    "Direct Vulkan drivers require VK_LUNARG_direct_driver_loading (loader 1.3.238+).")
  let cap2Ext = VkConstants.VK_KHR_GET_SURFACE_CAPABILITIES_2_EXTENSION_NAME
  let portExt = VkConstants.VK_KHR_PORTABILITY_ENUMERATION_EXTENSION_NAME
  let dbgExt = VkConstants.VK_EXT_DEBUG_UTILS_EXTENSION_NAME
  let (khrM, extM) = ("VK_KHR_surface_maintenance1", "VK_EXT_surface_maintenance1")
  maint = !hasExt(avail, cap2Ext) ? VulkanSwapchainMaintenanceVariant.None
    : (hasExt(avail, khrM) ? VulkanSwapchainMaintenanceVariant.Khr : (hasExt(avail, extM) ? VulkanSwapchainMaintenanceVariant.Ext : VulkanSwapchainMaintenanceVariant.None))
  debugUtils = diag != nil && hasExt(avail, dbgExt)
  validation = VulkanDiagnosticsValidation.Create(diag, debugUtils)
  let port = hasExt(avail, portExt)
  let enabled = List[string](req.Length + 8)
  for ext in req {
    if (port || ext != portExt) && (host.HasPresentationSurface || hasExt(avail, ext)) {
      addUnique(enabled, ext)
    }
  }
  if !host.HasPresentationSurface { addHeadlessSurfaceExts(avail, enabled) }
  let maintOn = maint != VulkanSwapchainMaintenanceVariant.None
  let maintName = maint == VulkanSwapchainMaintenanceVariant.Khr ? khrM : extM
  for p in [](bool, string){
    (hasExt(avail, "VK_EXT_swapchain_colorspace"), "VK_EXT_swapchain_colorspace"),
    (maintOn, maintName), (maintOn, cap2Ext),
    (debugUtils, dbgExt), (port, portExt), (direct, directExt),
  } { if p.Item1 { addUnique(enabled, p.Item2) } }
  enabledExts = enabled.ToArray()
  let mem = allocUtf8(enabledExts, out var ptrs)
  try {
    let goo *int8 = stackalloc[4]int8{int8('G'), int8('o'), int8('o'), int8(0)}
    var app = VkApplicationInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_APPLICATION_INFO, pApplicationName: goo, applicationVersion: 1u,
      pEngineName: goo, engineVersion: 1u, apiVersion: VkConstants.VK_API_VERSION_1_3,
    }
    var info = VkInstanceCreateInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_INSTANCE_CREATE_INFO, pApplicationInfo: &app,
      flags: port ? uint32(VkConstants.VK_INSTANCE_CREATE_ENUMERATE_PORTABILITY_BIT_KHR) : 0u,
      enabledExtensionCount: uint32(enabledExts.Length),
    }
    var dbg = VkDebugUtilsMessengerCreateInfoEXT{}
    if let v = validation {
      dbg = v.CreateInfo()
      info.pNext = *void(&dbg)
    }
    let dInfos *VkDirectDriverLoadingInfoLUNARG =
      stackalloc[drivers.Length]VkDirectDriverLoadingInfoLUNARG
    var dList = VkDirectDriverLoadingListLUNARG{}
    if direct {
      for i in 0 ... drivers.Length {
        dInfos[i] = VkDirectDriverLoadingInfoLUNARG{
          sType: VkConstants.VK_STRUCTURE_TYPE_DIRECT_DRIVER_LOADING_INFO_LUNARG,
          pfnGetInstanceProcAddr: drivers[i],
        }
      }
      dList = VkDirectDriverLoadingListLUNARG{
        sType: VkConstants.VK_STRUCTURE_TYPE_DIRECT_DRIVER_LOADING_LIST_LUNARG, pNext: info.pNext,
        driverCount: uint32(drivers.Length), pDrivers: dInfos,
        mode: VulkanDrivers.Exclusive
          ? VkConstants.VK_DIRECT_DRIVER_LOADING_MODE_EXCLUSIVE_LUNARG
          : VkConstants.VK_DIRECT_DRIVER_LOADING_MODE_INCLUSIVE_LUNARG,
      }
      info.pNext = *void(&dList)
    }
    var metal = VkExportMetalObjectCreateInfoEXT{
      sType: VkConstants.VK_STRUCTURE_TYPE_EXPORT_METAL_OBJECT_CREATE_INFO_EXT, pNext: info.pNext,
      exportObjectType: VkConstants.VK_EXPORT_METAL_OBJECT_TYPE_METAL_DEVICE_BIT_EXT,
    }
    if OperatingSystem.IsMacOS() { info.pNext = *void(&metal) }
    diag?.CaptureInstanceFacts(VkConstants.VK_API_VERSION_1_3, uint32(enabledExts.Length), debugUtils ? 1u : 0u)
    let addr = resolveGlobalProc(getProc, VkInstance.Null, "vkCreateInstance")
    vkCheck(addr != nint(0), "vkCreateInstance is unavailable")
    let create = cast[
      unmanaged[Cdecl](*VkInstanceCreateInfo, *VkAllocationCallbacks, *VkInstance) -> VkResult
    ](addr)
    var inst = VkInstance.Null
    var r VkResult
    fixed pin *VulkanWindowTargetExtensionPointer = ptrs {
      info.ppEnabledExtensionNames = enabledExts.Length > 0 ? &pin[0].Value : nil
      r = create(&info, nil, &inst)
    }
    if r == VkConstants.VK_ERROR_INCOMPATIBLE_DRIVER || r == VkConstants.VK_ERROR_INITIALIZATION_FAILED
      || r == VkConstants.VK_ERROR_EXTENSION_NOT_PRESENT {
      throw InvalidOperationException(
        VulkanWindowTarget.NoUsableDriverMessage() + " vkCreateInstance failed: $r")
    }
    VulkanPipelineFactory.Check(r, inst != VkInstance.Null, "vkCreateInstance")
    try { acc?.Allocate() } catch (_ Exception) {
      let _ = vkTryDestroyInstance(getProc, inst)
      rethrow
    }
    validation?.KeepAlive()
    return inst
  } finally { freeUtf8(mem) }
}

internal unsafe func vkLoadInstanceDispatch(
  getProc nint, inst VkInstance, hasSurface bool, hasSurfExt bool, debugUtils bool,
  out disp VkInstanceDispatch, out hasDestroy bool, out hasSurfDisp bool) {
  var d = VkInstanceDispatch{}
  vkCheck(nint(&d.vkGetPhysicalDeviceExternalSemaphoreProperties) - nint(&d.vkDestroyInstance)
    == nint(21 * nint.Size), "VkInstanceDispatch layout mismatch")
  let slots = *nint(&d)
  let optSurf = !hasSurface && hasSurfExt
  var (optAll, optN) = (optSurf, 0)
  var optIdx = [4]int32
  var optAddr = [4]nint
  hasDestroy = false
  let procs = VulkanDeviceBootstrap.InstProcs
  for i in 0 ... procs.Length {
    let e = procs[i]
    if e == "" { continue }
    let tag = e[0]
    if (tag == '!' && !debugUtils) || (tag == '?' && !hasSurface && !optSurf) { continue }
    let name = (tag == '?' || tag == '!') ? e.Substring(1) : e
    let addr = resolveGlobalProc(getProc, inst, name)
    if tag == '?' && optSurf {
      optIdx[optN] = i
      optAddr[optN] = addr
      optN++
      if addr == nint(0) { optAll = false }
      continue
    }
    vkCheck(addr != nint(0), "$name is unavailable")
    setProcSlot(slots, i, addr)
    if i == 0 { hasDestroy = true }
  }
  if optAll && optN > 0 { for i in 0 ... optN { setProcSlot(slots, optIdx[i], optAddr[i]) } }
  hasSurfDisp = hasSurface || (optAll && optN > 0)
  disp = d
}

internal unsafe func vkStartInstance(
  getProc nint, host VulkanSurfaceHost, diag VulkanDiagnostics?, acc VulkanObjectAccounting?,
  out inst VkInstance, out instDisp VkInstanceDispatch, out maint VulkanSwapchainMaintenanceVariant, out debugUtils bool,
  out val VulkanDiagnosticsValidation?, out msg VkDebugUtilsMessengerEXT, out msgMade bool,
  out hasDestroy bool, out surfReady bool, out exts []string, out msgRes VkResult) {
  inst = vkCreateInstance(getProc, host, diag, acc, out maint, out debugUtils, out val, out exts)
  let hasSurf = Array.IndexOf(exts, VkConstants.VK_KHR_SURFACE_EXTENSION_NAME) >= 0
  vkLoadInstanceDispatch(getProc, inst, host.HasPresentationSurface, hasSurf, debugUtils,
    out instDisp, out hasDestroy, out surfReady)
  msg = VkDebugUtilsMessengerEXT.Null
  msgMade = false
  msgRes = VkConstants.VK_SUCCESS
  if debugUtils && val != nil && inst != VkInstance.Null {
    msg = vkCreateValidationMessenger(instDisp, inst, val, acc, out msgRes)
    msgMade = msg != VkDebugUtilsMessengerEXT.Null
  }
}

internal unsafe func vkCreateValidationMessenger(
  inst VkInstanceDispatch, h VkInstance, val VulkanDiagnosticsValidation?,
  acc VulkanObjectAccounting?, out r VkResult) VkDebugUtilsMessengerEXT {
  r = VkConstants.VK_SUCCESS
  guard let cur = val else { return VkDebugUtilsMessengerEXT.Null }
  if h == VkInstance.Null || inst.vkCreateDebugUtilsMessengerEXT == nil {
    return VkDebugUtilsMessengerEXT.Null
  }
  var info = cur.CreateInfo()
  var m = VkDebugUtilsMessengerEXT.Null
  r = inst.vkCreateDebugUtilsMessengerEXT(h, &info, nil, &m)
  if r != VkConstants.VK_SUCCESS || m == VkDebugUtilsMessengerEXT.Null { return VkDebugUtilsMessengerEXT.Null }
  try { acc?.Allocate() } catch (_ Exception) {
    inst.vkDestroyDebugUtilsMessengerEXT(h, m, nil)
    rethrow
  }
  cur.KeepAlive()
  return m
}

internal unsafe func vkDestroyValidationMessenger(
  inst VkInstanceDispatch, h VkInstance, ref m VkDebugUtilsMessengerEXT, ref created bool,
  val VulkanDiagnosticsValidation?, acc VulkanObjectAccounting?) {
  if created && h != VkInstance.Null && inst.vkDestroyDebugUtilsMessengerEXT != nil {
    try { inst.vkDestroyDebugUtilsMessengerEXT(h, m, nil) } catch (_ Exception) { }
    acc?.Release()
    m = VkDebugUtilsMessengerEXT.Null
    created = false
  }
  val?.KeepAlive()
}

internal unsafe func vkSelectQueueFamilies(
  inst VkInstanceDispatch, cand VkPhysicalDevice, hasSurface bool,
  surf VkSurfaceKHR, out sel VulkanQueueSelection) bool {
  sel = VulkanQueueSelection{}
  var n = 0u
  inst.vkGetPhysicalDeviceQueueFamilyProperties(cand, &n, nil)
  if n == 0u { return false }
  let stack *VkQueueFamilyProperties = stackalloc[32]VkQueueFamilyProperties
  let heap = int32(n) > 32
    ? [int32(n)]VkQueueFamilyProperties : Array.Empty[VkQueueFamilyProperties]()
  fixed pin *VkQueueFamilyProperties = heap {
    let fams = int32(n) > 32 ? pin : stack
    inst.vkGetPhysicalDeviceQueueFamilyProperties(cand, &n, fams)
    var (gfx, gfxN, gfxTs, pres) = (uint32.MaxValue, 0u, 0u, uint32.MaxValue)
    let reqMask = uint32(VkConstants.VK_QUEUE_GRAPHICS_BIT) | uint32(VkConstants.VK_QUEUE_COMPUTE_BIT)
    for i in 0 ... int32(n) {
      let (idx, f) = (uint32(i), fams[i])
      if f.queueCount == 0u { continue }
      let isGfx = (f.queueFlags & reqMask) == reqMask
      if isGfx && gfx == uint32.MaxValue {
        gfx = idx
        gfxN = f.queueCount
        gfxTs = f.timestampValidBits
      }
      if !hasSurface {
        if !isGfx { continue }
        sel = VulkanQueueSelection(idx, f.queueCount, idx, f.timestampValidBits)
        return true
      }
      var ok = VkConstants.VK_FALSE
      let r = inst.vkGetPhysicalDeviceSurfaceSupportKHR(cand, idx, surf, &ok)
      if r == VkConstants.VK_ERROR_SURFACE_LOST_KHR {
        throw ExternalException("Vulkan surface lost during device selection", int32(r))
      }
      if r == VkConstants.VK_SUCCESS && ok == VkConstants.VK_TRUE {
        if pres == uint32.MaxValue { pres = idx }
        if isGfx {
          sel = VulkanQueueSelection(idx, f.queueCount, idx, f.timestampValidBits)
          return true
        }
      }
    }
    if hasSurface && gfx != uint32.MaxValue && pres != uint32.MaxValue {
      sel = VulkanQueueSelection(gfx, gfxN, pres, gfxTs)
      return true
    }
  }
  return false
}

internal unsafe func vkCheckDeviceExtensions(
  inst VkInstanceDispatch, cand VkPhysicalDevice, maint VulkanSwapchainMaintenanceVariant,
  out caps VulkanDeviceCapabilities, requireSwapchain bool = true) bool {
  caps = VulkanDeviceCapabilities{}
  caps.ExternalInfo.Flags = VulkanExternalExtensionInfo.Swizzle
  let exts = enumExts(nil, inst.vkEnumerateDeviceExtensionProperties, cand)
  if exts.Length == 0 { return false }
  let extTab = platformExternalExts()
  let coreTab = []string{
    VkConstants.VK_KHR_SWAPCHAIN_EXTENSION_NAME, "VK_EXT_swapchain_maintenance1",
    "VK_KHR_swapchain_maintenance1", VkConstants.VK_KHR_PORTABILITY_SUBSET_EXTENSION_NAME,
    VkConstants.VK_EXT_MEMORY_BUDGET_EXTENSION_NAME, "VK_KHR_swapchain_mutable_format",
    "VK_KHR_incremental_present",
  }
  var mask = 0u
  fixed ptr *VkExtensionProperties = exts {
    for i in 0 ... exts.Length {
      let e = ptr + i
      for p in extTab {
        if VulkanDeviceBootstrap.ExtensionNameEquals(e, p.Item2) {
          caps.ExternalInfo.Flags |= p.Item1
        }
      }
      for k in 0 ... coreTab.Length {
        if VulkanDeviceBootstrap.ExtensionNameEquals(e, coreTab[k]) {
          mask |= 1u << k
          break
        }
      }
    }
  }
  caps.SwapchainSupported = (mask & 1u) != 0u
  caps.PortabilitySubsetSupported = (mask & 8u) != 0u
  caps.MemoryBudgetSupported = (mask & 16u) != 0u
  caps.SwapchainMutableFormat = (mask & 32u) != 0u
  caps.IncrementalPresent = (mask & 64u) != 0u
  if !caps.SwapchainSupported && requireSwapchain { return false }
  if caps.SwapchainSupported {
    if maint == VulkanSwapchainMaintenanceVariant.Khr && (mask & 4u) != 0u { caps.SwapchainMaintenanceVariant = VulkanSwapchainMaintenanceVariant.Khr }
    else if maint == VulkanSwapchainMaintenanceVariant.Ext && (mask & 2u) != 0u { caps.SwapchainMaintenanceVariant = VulkanSwapchainMaintenanceVariant.Ext }
  }
  if caps.ExternalInfo.Has(VulkanExternalExtensionInfo.Dma)
    && !caps.ExternalInfo.Has(VulkanExternalExtensionInfo.Memory) {
    caps.ExternalInfo.Flags &= ~VulkanExternalExtensionInfo.Dma
  }
  if caps.ExternalInfo.Has(VulkanExternalExtensionInfo.Android)
    && !caps.ExternalInfo.Has(VulkanExternalExtensionInfo.Foreign) {
    caps.ExternalInfo.Flags &= ~VulkanExternalExtensionInfo.Android
  }
  return true
}

internal unsafe func vkEvalPhysicalDevice(
  inst VkInstanceDispatch, cand VkPhysicalDevice, apiVer uint32, hasSurf bool,
  surf VkSurfaceKHR, maint VulkanSwapchainMaintenanceVariant, reqSwap bool,
  out sel VulkanQueueSelection, out caps VulkanDeviceCapabilities) string {
  sel = VulkanQueueSelection{}
  caps = VulkanDeviceCapabilities{}
  if apiVer < VkConstants.VK_API_VERSION_1_3 { return "Vulkan 1.3 unavailable" }
  if !vkSelectQueueFamilies(inst, cand, hasSurf, surf, out sel) {
    return "graphics presentation queue unavailable"
  }
  if !vkCheckDeviceExtensions(inst, cand, maint, out caps, reqSwap) {
    return "required device extensions unavailable"
  }
  return vkMissingFeatures(inst, cand, ref caps)
}

internal unsafe func vkMissingFeatures(
  inst VkInstanceDispatch, cand VkPhysicalDevice, ref caps VulkanDeviceCapabilities) string {
  var c = vkFeatureChain{}
  initFeatureChain(&c, caps, false)
  inst.vkGetPhysicalDeviceFeatures2(cand, &c.F2)
  if caps.PortabilitySubsetSupported && c.Portability.imageViewFormatSwizzle == 0u {
    caps.ExternalInfo.Flags &= ~VulkanExternalExtensionInfo.Swizzle
  } else { caps.ExternalInfo.Flags |= VulkanExternalExtensionInfo.Swizzle }
  var fmt = VkFormatProperties{}
  inst.vkGetPhysicalDeviceFormatProperties(cand, VkConstants.VK_FORMAT_R16G16B16A16_SINT, &fmt)
  let t = VkConstants.VK_TRUE
  if c.F12.timelineSemaphore != t { return "timeline semaphores unavailable" }
  if c.F13.synchronization2 != t { return "synchronization2 unavailable" }
  if c.F13.dynamicRendering != t { return "dynamic rendering unavailable" }
  if c.F13.shaderDemoteToHelperInvocation != t { return "shaderDemoteToHelperInvocation unavailable" }
  if (fmt.bufferFeatures & uint32(VkConstants.VK_FORMAT_FEATURE_UNIFORM_TEXEL_BUFFER_BIT)) == 0u {
    return "required text format unavailable"
  }
  if caps.SwapchainMaintenanceVariant != VulkanSwapchainMaintenanceVariant.None && c.Maint.swapchainMaintenance1 != t {
    return "swapchain maintenance unavailable"
  }
  return ""
}

internal func vkPreserveDeviceOrder() bool {
  for k in []string{"DRI_PRIME", "VK_LOADER_DEVICE_SELECT", "MESA_VK_DEVICE_SELECT",
    "__VK_LAYER_NV_optimus"} {
    if !string.IsNullOrEmpty(Environment.GetEnvironmentVariable(k)) { return true }
  }
  return Environment.GetEnvironmentVariable("MESA_VK_DEVICE_SELECT_FORCE_DEFAULT_DEVICE") == "1"
    || Environment.GetEnvironmentVariable("__NV_PRIME_RENDER_OFFLOAD") == "1"
}

internal unsafe func vkEnumPhysicalDevices(
  inst VkInstanceDispatch, h VkInstance) []VkPhysicalDevice {
  var n = 0u
  var buf = Array.Empty[VkPhysicalDevice]()
  while true {
    let s0 = inst.vkEnumeratePhysicalDevices(h, &n, nil)
    vkCheck(s0 != VkConstants.VK_ERROR_INITIALIZATION_FAILED
      && !(s0 == VkConstants.VK_SUCCESS && n == 0u), VulkanWindowTarget.NoUsableDriverMessage())
    vkCheck(s0 == VkConstants.VK_SUCCESS, "Vulkan physical device enumeration failed")
    if int32(n) > buf.Length { buf = [int32(n)]VkPhysicalDevice }
    var s1 VkResult
    fixed p *VkPhysicalDevice = buf { s1 = inst.vkEnumeratePhysicalDevices(h, &n, p) }
    if s1 == VkConstants.VK_SUCCESS {
      vkCheck(n != 0u, VulkanWindowTarget.NoUsableDriverMessage())
      return trimBuf(buf, int32(n))
    }
    vkCheck(s1 == VkConstants.VK_INCOMPLETE, "Vulkan physical device enumeration failed")
    n = 0u
  }
}

internal unsafe func vkSortPhysicalDevices(
  inst VkInstanceDispatch, devs []VkPhysicalDevice, prefLuid uint64, report bool,
  out props []VkPhysicalDeviceProperties, out preserve bool) []int32 {
  let n = devs.Length
  props = [n]VkPhysicalDeviceProperties
  let (order, ranks) = ([n]int32, [n]int32)
  preserve = vkPreserveDeviceOrder()
  for i in 0 ... n {
    inst.vkGetPhysicalDeviceProperties(devs[i], &props[i])
    if report && VulkanDiagnostics.StartupReportEnabled {
      VulkanStartupReport.Current?.Adapter(&props[i])
    }
    var rank = deviceRank(props[i].deviceType)
    if prefLuid != 0uL && props[i].deviceType != VkConstants.VK_PHYSICAL_DEVICE_TYPE_CPU
      && VulkanCompositionPresentation.TryGetDeviceLuid(inst, devs[i]) == prefLuid { rank += 10 }
    ranks[i] = rank
    order[i] = i
    if preserve { continue }
    var pos = i
    while pos > 0 && ranks[order[pos]] > ranks[order[pos - 1]] {
      let tmp = order[pos - 1]
      order[pos - 1] = order[pos]
      order[pos] = tmp
      pos--
    }
  }
  return order
}

internal unsafe func vkBuildDeviceFacts(
  p *VkPhysicalDeviceProperties, tsBits uint32, mutableFmt bool,
  incPresent bool) VulkanSharedDeviceFacts -> VulkanSharedDeviceFacts{
  ApiVersion: p -> apiVersion, DriverVersion: p -> driverVersion,
  VendorId: p -> vendorID, DeviceId: p -> deviceID, DeviceType: p -> deviceType,
  MaxImageDimension2D: p -> limits.maxImageDimension2D,
  DeviceName: Marshal.PtrToStringUTF8(nint(&p -> deviceName[0])) ?? "",
  TimestampValidBits: tsBits, TimestampPeriod: p -> limits.timestampPeriod,
  TimestampComputeAndGraphics: p -> limits.timestampComputeAndGraphics,
  SwapchainMutableFormat: mutableFmt, IncrementalPresent: incPresent,
}

private unsafe func createVkDevice(
  getProc nint, inst VkInstance, instDisp VkInstanceDispatch, phys VkPhysicalDevice,
  qSel VulkanQueueSelection, caps VulkanDeviceCapabilities, acc VulkanObjectAccounting?) VkDevice {
  var chain = vkFeatureChain{}
  initFeatureChain(&chain, caps, true)
  let prios *float32 = stackalloc[2]float32{1.0F, 1.0F}
  let qInfos *VkDeviceQueueCreateInfo = stackalloc[2]VkDeviceQueueCreateInfo
  let same = qSel.GraphicsFamilyIndex == qSel.PresentFamilyIndex
  qInfos[0] = VkDeviceQueueCreateInfo{
    sType: VkConstants.VK_STRUCTURE_TYPE_DEVICE_QUEUE_CREATE_INFO,
    queueFamilyIndex: qSel.GraphicsFamilyIndex,
    queueCount: same && qSel.GraphicsQueueCount >= 2u ? 2u : 1u, pQueuePriorities: prios,
  }
  if !same {
    qInfos[1] = VkDeviceQueueCreateInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_DEVICE_QUEUE_CREATE_INFO,
      queueFamilyIndex: qSel.PresentFamilyIndex, queueCount: 1u, pQueuePriorities: prios,
    }
  }
  let exts = List[string](13)
  let maintName = caps.SwapchainMaintenanceVariant == VulkanSwapchainMaintenanceVariant.Khr
    ? "VK_KHR_swapchain_maintenance1" : "VK_EXT_swapchain_maintenance1"
  for p in [](bool, string){
    (caps.SwapchainSupported, VkConstants.VK_KHR_SWAPCHAIN_EXTENSION_NAME),
    (caps.PortabilitySubsetSupported, VkConstants.VK_KHR_PORTABILITY_SUBSET_EXTENSION_NAME),
    (caps.SwapchainMaintenanceVariant != VulkanSwapchainMaintenanceVariant.None, maintName),
    (caps.MemoryBudgetSupported, VkConstants.VK_EXT_MEMORY_BUDGET_EXTENSION_NAME),
    (caps.SwapchainMutableFormat, "VK_KHR_swapchain_mutable_format"),
    (caps.IncrementalPresent, "VK_KHR_incremental_present"),
  } { if p.Item1 { exts.Add(p.Item2) } }
  for p in platformExternalExts() { if caps.ExternalInfo.Has(p.Item1) { exts.Add(p.Item2) } }
  let mem = allocUtf8(exts.ToArray(), out var ptrs)
  try {
    var info = VkDeviceCreateInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_DEVICE_CREATE_INFO, pNext: *void(&chain.F2),
      queueCreateInfoCount: same ? 1u : 2u, pQueueCreateInfos: qInfos,
      enabledExtensionCount: uint32(ptrs.Length),
    }
    var dev = VkDevice.Null
    var r VkResult
    fixed pin *VulkanWindowTargetExtensionPointer = ptrs {
      info.ppEnabledExtensionNames = ptrs.Length > 0 ? &pin[0].Value : nil
      r = instDisp.vkCreateDevice(phys, &info, nil, &dev)
    }
    VulkanPipelineFactory.Check(r, dev != VkDevice.Null, "vkCreateDevice")
    try { acc?.Allocate() } catch (_ Exception) {
      let _ = vkTryDestroyDevice(getProc, inst, dev)
      rethrow
    }
    return dev
  } finally { freeUtf8(mem) }
}

private unsafe func loadDevSlice(
  inst VkInstanceDispatch, dev VkDevice, slots *nint,
  start int32, count int32, loadSwap bool, loadTs bool) {
  let procs = VulkanDeviceBootstrap.DevProcs
  for i in 0 ... count {
    let e = procs[start + i]
    let tag = e[0]
    if (tag == '?' && !loadSwap) || (tag == '#' && !loadTs) { continue }
    let name = (tag == '?' || tag == '#') ? e.Substring(1) : e
    let addr = VulkanDeviceBootstrap.ResolveDeviceProc(inst, dev, name)
    vkCheck(addr != nint(0), "$name is unavailable")
    setProcSlot(slots, i, addr)
  }
}

private unsafe func loadDeviceDispatch(
  inst VkInstanceDispatch, dev VkDevice, ext VulkanExternalExtensionInfo,
  loadTs bool, out disp VkDeviceDispatch, out hasDestroy bool,
  out waitIdle nint, loadSwap bool = true) {
  var d = VkDeviceDispatch{}
  vkCheck(nint(&d.vkCmdBindDescriptorSets) - nint(&d.vkDestroyDevice) == nint(80 * nint.Size),
    "VkDeviceDispatch layout mismatch")
  loadDevSlice(inst, dev, *nint(&d), 0, VulkanDeviceBootstrap.DevProcs.Length, loadSwap, loadTs)
  hasDestroy = (*nint(&d))[0] != nint(0)
  resolveExtDispatch(inst, dev, ext, ref d)
  disp = d
  waitIdle = VulkanDeviceBootstrap.ResolveDeviceProc(inst, dev, "vkDeviceWaitIdle")
  vkCheck(waitIdle != nint(0), "vkDeviceWaitIdle is unavailable")
}

internal unsafe func vkLoadTimestampDispatch(
  inst VkInstanceDispatch, dev VkDevice, ref disp VkDeviceDispatch) {
  var d = disp
  vkCheck(nint(&d.vkCmdWriteTimestamp2) - nint(&d.vkCreateQueryPool) == nint(4 * nint.Size),
    "VkDeviceDispatch timestamp layout mismatch")
  loadDevSlice(inst, dev, *nint(&d.vkCreateQueryPool), 26, 5, false, true)
  disp = d
}

private unsafe func resolveExtDispatch(
  inst VkInstanceDispatch, dev VkDevice, ext VulkanExternalExtensionInfo,
  ref disp VkDeviceDispatch) {
  var d = disp
  let hasMem = ext.Has(VulkanExternalExtensionInfo.Memory)
  let winMem = VkExternalConstants.OpaqueWin32 | VkExternalConstants.D3D11Texture | VkExternalConstants.D3D12Resource
  d.ExternalMemoryKinds = !hasMem ? 0u : (OperatingSystem.IsWindows() ? winMem : VkExternalConstants.OpaqueFd)
  d.ForeignQueueFamily = ext.Has(VulkanExternalExtensionInfo.Foreign)
  if hasMem && ext.Has(VulkanExternalExtensionInfo.Dma)
    && ext.Has(VulkanExternalExtensionInfo.Modifier)
    && tryLoadProc(inst, dev, "vkGetMemoryFdPropertiesKHR", *void(&d.vkGetMemoryFdPropertiesKHR)) {
    d.ExternalMemoryKinds |= VkExternalConstants.DmaBuf
  }
  if OperatingSystem.IsAndroid() && ext.Has(VulkanExternalExtensionInfo.Android)
    && d.ForeignQueueFamily && tryLoadProc(inst, dev,
      "vkGetAndroidHardwareBufferPropertiesANDROID",
      *void(&d.vkGetAndroidHardwareBufferPropertiesANDROID)) {
    d.ExternalMemoryKinds |= VkExternalConstants.AndroidHardwareBuffer
  }
  d.ImageViewFormatSwizzle = ext.Has(VulkanExternalExtensionInfo.Swizzle)
  if ext.Has(VulkanExternalExtensionInfo.Metal)
    && tryLoadProc(inst, dev, "vkExportMetalObjectsEXT", *void(&d.vkExportMetalObjectsEXT)) {
    var id = VkExportMetalDeviceInfoEXT{ sType: VkConstants.VK_STRUCTURE_TYPE_EXPORT_METAL_DEVICE_INFO_EXT }
    var info = VkExportMetalObjectsInfoEXT{
      sType: VkConstants.VK_STRUCTURE_TYPE_EXPORT_METAL_OBJECTS_INFO_EXT, pNext: *void(&id),
    }
    d.vkExportMetalObjectsEXT(dev, &info)
    d.MetalDevice = id.mtlDevice
    d.MetalObjects = id.mtlDevice != nint(0)
  }
  if OperatingSystem.IsWindows() && hasMem && !tryLoadProc(
    inst, dev, "vkGetMemoryWin32HandlePropertiesKHR", *void(&d.vkGetMemoryWin32HandlePropertiesKHR)) {
    d.ExternalMemoryKinds = VkExternalConstants.OpaqueWin32
  }
  if ext.Has(VulkanExternalExtensionInfo.Semaphore) {
    if OperatingSystem.IsWindows() {
      if tryLoadProc(inst, dev, "vkImportSemaphoreWin32HandleKHR",
        *void(&d.vkImportSemaphoreWin32HandleKHR)) {
        d.ExternalSemaphoreKinds = VkExternalConstants.SemaphoreOpaqueWin32 | VkExternalConstants.SemaphoreD3D12Fence
      }
    } else if tryLoadProc(inst, dev, "vkImportSemaphoreFdKHR", *void(&d.vkImportSemaphoreFdKHR)) {
      d.ExternalSemaphoreKinds = VkExternalConstants.SemaphoreOpaqueFd | VkExternalConstants.SemaphoreSyncFd
    }
  }
  disp = d
}

private unsafe func acquireQueues(
  vk VkDeviceDispatch, dev VkDevice, qSel VulkanQueueSelection,
  out gQueue VkQueue, out pQueue VkQueue) {
  gQueue = VkQueue.Null
  pQueue = VkQueue.Null
  vk.vkGetDeviceQueue(dev, qSel.GraphicsFamilyIndex, 0u, &gQueue)
  vkCheck(gQueue != VkQueue.Null, "Vulkan queue acquisition failed")
  if qSel.GraphicsFamilyIndex == qSel.PresentFamilyIndex {
    if qSel.GraphicsQueueCount >= 2u { vk.vkGetDeviceQueue(dev, qSel.GraphicsFamilyIndex, 1u, &pQueue) }
    if pQueue == VkQueue.Null { pQueue = gQueue }
  } else {
    vk.vkGetDeviceQueue(dev, qSel.PresentFamilyIndex, 0u, &pQueue)
    vkCheck(pQueue != VkQueue.Null, "Vulkan present queue acquisition failed")
  }
}

internal unsafe func vkCreateDeviceRuntime(
  getProc nint, ref spec VulkanSharedRuntimeInit, qSel VulkanQueueSelection,
  caps VulkanDeviceCapabilities, surfDispReady bool) VulkanSharedLease {
  spec.Device = createVkDevice(getProc, spec.Instance, spec.InstanceDispatch,
    spec.PhysicalDevice, qSel, caps, spec.SharedObjectAccounting)
  loadDeviceDispatch(spec.InstanceDispatch, spec.Device, caps.ExternalInfo,
    spec.Diagnostics != nil, out spec.Dispatch, out spec.DeviceDestroyAvailable,
    out spec.DeviceWaitIdleAddress, caps.SwapchainSupported)
  acquireQueues(spec.Dispatch, spec.Device, qSel, out spec.GraphicsQueue, out spec.PresentQueue)
  spec.GraphicsFamilyIndex = qSel.GraphicsFamilyIndex
  spec.PresentFamilyIndex = qSel.PresentFamilyIndex
  spec.SwapchainMaintenanceVariant = caps.SwapchainMaintenanceVariant
  spec.MemoryBudgetAvailable = caps.MemoryBudgetSupported
  spec.SurfacePresentationReady = surfDispReady && caps.SwapchainSupported
  return VulkanSharedRuntime.Create(ref spec)
}

internal unsafe class VulkanDeviceBootstrap {
  shared {
    internal let InstProcs []string = []string{
      "vkDestroyInstance", "vkEnumeratePhysicalDevices",
      "vkGetPhysicalDeviceQueueFamilyProperties", "vkGetPhysicalDeviceProperties", "",
      "?vkGetPhysicalDeviceSurfaceSupportKHR", "vkGetDeviceProcAddr",
      "vkGetPhysicalDeviceFeatures2", "vkEnumerateDeviceExtensionProperties",
      "?vkGetPhysicalDeviceSurfaceCapabilitiesKHR", "?vkGetPhysicalDeviceSurfaceFormatsKHR",
      "?vkGetPhysicalDeviceSurfacePresentModesKHR", "vkGetPhysicalDeviceMemoryProperties",
      "vkGetPhysicalDeviceMemoryProperties2", "vkGetPhysicalDeviceFormatProperties",
      "vkGetPhysicalDeviceFormatProperties2", "vkCreateDevice",
      "!vkCreateDebugUtilsMessengerEXT", "!vkDestroyDebugUtilsMessengerEXT",
      "vkGetPhysicalDeviceProperties2", "vkGetPhysicalDeviceImageFormatProperties2",
      "vkGetPhysicalDeviceExternalSemaphoreProperties",
    }

    internal let DevProcs []string = []string{
      "vkDestroyDevice", "vkGetDeviceQueue", "?vkCreateSwapchainKHR", "?vkDestroySwapchainKHR",
      "?vkGetSwapchainImagesKHR", "vkCreateCommandPool", "vkDestroyCommandPool",
      "vkAllocateCommandBuffers", "vkFreeCommandBuffers", "vkResetCommandBuffer",
      "vkCreateSemaphore", "vkDestroySemaphore", "vkGetSemaphoreCounterValue", "vkWaitSemaphores",
      "vkCreateFence", "vkDestroyFence", "vkWaitForFences", "vkGetFenceStatus", "vkResetFences",
      "?vkAcquireNextImageKHR", "vkBeginCommandBuffer", "vkEndCommandBuffer",
      "vkCmdPipelineBarrier2", "vkCmdClearColorImage", "vkQueueSubmit2", "?vkQueuePresentKHR",
      "#vkCreateQueryPool", "#vkDestroyQueryPool", "#vkGetQueryPoolResults",
      "#vkCmdResetQueryPool", "#vkCmdWriteTimestamp2", "vkCreateImageView", "vkDestroyImageView",
      "vkCreateShaderModule", "vkDestroyShaderModule", "vkCreatePipelineLayout",
      "vkDestroyPipelineLayout", "vkCreatePipelineCache", "vkDestroyPipelineCache",
      "vkGetPipelineCacheData", "vkCreateGraphicsPipelines", "vkCreateComputePipelines",
      "vkDestroyPipeline", "vkCmdBeginRendering", "vkCmdEndRendering", "vkCmdBindPipeline",
      "vkCmdPushConstants", "vkCmdDraw", "vkCmdDispatch", "vkCmdSetViewport", "vkCmdSetScissor",
      "vkCreateImage", "vkDestroyImage", "vkGetImageMemoryRequirements2", "vkAllocateMemory",
      "vkFreeMemory", "vkBindImageMemory2", "vkCreateBuffer", "vkDestroyBuffer",
      "vkGetBufferMemoryRequirements2", "vkBindBufferMemory2", "vkMapMemory", "vkUnmapMemory",
      "vkInvalidateMappedMemoryRanges", "vkFlushMappedMemoryRanges", "vkCmdCopyBuffer",
      "vkCmdCopyBufferToImage", "vkCmdCopyImageToBuffer", "vkCmdCopyImage", "vkCmdBlitImage",
      "vkCreateBufferView", "vkDestroyBufferView", "vkCreateSampler", "vkDestroySampler",
      "vkCreateDescriptorSetLayout", "vkDestroyDescriptorSetLayout", "vkCreateDescriptorPool",
      "vkDestroyDescriptorPool", "vkAllocateDescriptorSets", "vkUpdateDescriptorSets",
      "vkCmdBindDescriptorSets",
    }

    internal func ResolveDeviceProc(inst VkInstanceDispatch, dev VkDevice, name string) nint {
      let utf8 *int8 = stackalloc[128]int8
      return writeAscii(name, utf8)
        ? ((inst.vkGetDeviceProcAddr(dev, utf8) as nint?) ?? nint(0)) : nint(0)
    }

    internal func ExtensionNameEquals(prop *VkExtensionProperties, expected string) bool {
      let len = expected.Length
      let raw = *uint8(prop)
      if len >= int32(VkConstants.VK_MAX_EXTENSION_NAME_SIZE) || raw[len] != uint8(0) { return false }
      for i in 0 ... len {
        if expected[i] > '\u007f' || raw[i] != uint8(expected[i]) { return false }
      }
      return true
    }

    internal func ResolveTextAtlasByteSize(maxBytes uint64) uint64 {
      let f = testAtlasBytes(maxBytes)
      return f >= 8192uL ? f : Math.Min(maxBytes, 1048576uL)
    }

    internal func ResolveTextAtlasMaxByteSize(maxBytes uint64, initBytes uint64) uint64 ->
      testAtlasBytes(maxBytes) >= 8192uL ? initBytes
        : Math.Max(Math.Min(maxBytes, uint64(VulkanTextAtlasSet.MaxGrowableAtlasByteSize)), initBytes)

    internal func CreateSecondaryDevice(
      getProc nint, inst VkInstance, instDisp VkInstanceDispatch, phys VkPhysicalDevice,
      qSel VulkanQueueSelection, caps VulkanDeviceCapabilities, acc VulkanObjectAccounting?,
      loadTs bool) VulkanSecondaryDeviceResult {
      let dev = createVkDevice(getProc, inst, instDisp, phys, qSel, caps, acc)
      try {
        loadDeviceDispatch(instDisp, dev, caps.ExternalInfo, loadTs,
          out var disp, out _, out _, caps.SwapchainSupported)
        return VulkanSecondaryDeviceResult(dev, disp)
      } catch (_ Exception) {
        let _ = vkTryDestroyDevice(getProc, inst, dev)
        acc?.Release()
        rethrow
      }
    }

    internal func BootstrapHeadlessSharedRuntime(
      host VulkanSurfaceHost, out vulkanLoaded bool) VulkanSharedLease {
      vulkanLoaded = false
      if let cur = VulkanSharedRuntime.TryAcquire() { return cur }
      vkCheck(host.LoadVulkanLibrary(), "Vulkan loader initialization failed")
      vulkanLoaded = true
      let getProc = host.GetVulkanGetInstanceProcAddr()
      if getProc == nint(0) {
        vkIgnore(() -> { host.UnloadVulkanLibrary() })
        vulkanLoaded = false
        throw InvalidOperationException("Vulkan global procedure lookup is unavailable")
      }
      let diag = VulkanDiagnostics.Create(VulkanDiagnostics.Enabled)
      let acc = diag != nil ? VulkanObjectAccounting(nil) : nil
      let sharedAcc = acc != nil ? VulkanObjectAccounting(acc) : nil
      var inst = VkInstance.Null
      var instDisp = VkInstanceDispatch{}
      var hasInstDestroy = false
      var val VulkanDiagnosticsValidation?
      var msg = VkDebugUtilsMessengerEXT.Null
      var msgCreated = false
      try {
        vkStartInstance(getProc, host, diag, sharedAcc, out inst, out instDisp, out var maint,
          out var debugUtils, out val, out msg, out msgCreated, out hasInstDestroy,
          out var surfReady, out var exts, out _)
        let devs = vkEnumPhysicalDevices(instDisp, inst)
        let order = vkSortPhysicalDevices(instDisp, devs, 0uL, false, out var props, out _)
        var rejected = ""
        for idx in order {
          let cand = devs[idx]
          var p = props[idx]
          let miss = vkEvalPhysicalDevice(
            instDisp, cand, p.apiVersion, false, VkSurfaceKHR.Null, maint, false,
            out var sel, out var caps)
          if miss != "" {
            rejected += (rejected == "" ? "" : ", ") + miss
            continue
          }
          var spec = VulkanSharedRuntimeInit{
            Instance: inst, InstanceDispatch: instDisp, PhysicalDevice: cand,
            InstanceMaintenanceVariant: maint,
            Facts: vkBuildDeviceFacts(
              &p, sel.TimestampValidBits, caps.SwapchainMutableFormat, caps.IncrementalPresent),
            Diagnostics: diag, DebugUtilsEnabled: debugUtils, Validation: val,
            ValidationMessenger: msg, ValidationMessengerCreated: msgCreated,
            InstanceDestroyAvailable: hasInstDestroy, ObjectAccounting: acc,
            SharedObjectAccounting: sharedAcc, Host: host, EnabledInstanceExtensions: exts,
          }
          try {
            let lease = vkCreateDeviceRuntime(getProc, ref spec, sel, caps, surfReady)
            lease.Runtime.Publish()
            return lease
          } catch (err Exception) {
            if spec.Device != VkDevice.Null {
              let _ = vkTryDestroyDevice(getProc, inst, spec.Device)
              sharedAcc?.Release()
            }
            rejected += (rejected == "" ? "" : ", ") + err.Message
          }
        }
        throw InvalidOperationException(
          "No Vulkan physical device satisfies Goo offscreen requirements: $rejected")
      } catch (_ Exception) {
        vkDestroyValidationMessenger(instDisp, inst, ref msg, ref msgCreated, val, sharedAcc)
        if inst != VkInstance.Null {
          if hasInstDestroy { vkIgnore(() -> { instDisp.vkDestroyInstance(inst, nil) }) }
          else { let _ = vkTryDestroyInstance(getProc, inst) }
          sharedAcc?.Release()
        }
        vkIgnore(() -> { host.UnloadVulkanLibrary() })
        vulkanLoaded = false
        rethrow
      }
    }
  }
}
