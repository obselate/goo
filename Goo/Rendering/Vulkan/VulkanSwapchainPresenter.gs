package Goo

import System
import System.Runtime.ExceptionServices
import System.Runtime.InteropServices
import System.Threading.Tasks

internal class VulkanPresentModeSelector {
  shared {
    internal func TrySelect(
      vsync bool, hasImmediate bool, hasMailbox bool, hasFifo bool,
      out selected VkPresentModeKHR) bool {
      selected = if vsync { hasFifo ? VkConstants.VK_PRESENT_MODE_FIFO_KHR : VkPresentModeKHR(0) }
        else if hasImmediate { VkConstants.VK_PRESENT_MODE_IMMEDIATE_KHR }
        else if hasMailbox { VkConstants.VK_PRESENT_MODE_MAILBOX_KHR }
        else if hasFifo { VkConstants.VK_PRESENT_MODE_FIFO_KHR }
        else { VkPresentModeKHR(0) }
      return vsync ? hasFifo : (hasImmediate || hasMailbox || hasFifo)
    }
  }
}

internal unsafe struct VulkanSwapchainCreateSpec {
  internal var Device VkDevice
  internal var Dispatch VkDeviceDispatch
  internal var InstanceDispatch VkInstanceDispatch
  internal var PhysicalDevice VkPhysicalDevice
  internal var Surface VkSurfaceKHR
  internal var GraphicsFamilyIndex uint32
  internal var PresentFamilyIndex uint32
  internal var SwapchainMutableFormat bool
  internal var SwapchainMaintenanceVariant VulkanSwapchainMaintenanceVariant
  internal var WindowObjectAccounting VulkanObjectAccounting?
  internal var Diagnostics VulkanDiagnostics?
  internal var Runtime VulkanSharedRuntime?
  internal var OldSwapchain VkSwapchainKHR
  internal var PreviousComposition VulkanCompositionPresentation?
  internal var GenerationId uint64
  internal var Width int32
  internal var Height int32
  internal var Vsync bool
  internal var Transparent bool
  internal var LiveResize bool
  internal var AllowInherited bool
  internal var PreferExtent bool
  internal var PreferMinimumImageCount bool
  internal var IsPopup bool
  internal var Hwnd nint
  internal var OnFirstSwapchain Action[uint64]
}

internal unsafe class VulkanSwapchainPresenter {
  internal var StartupTask Task[VulkanSwapchainCreationResult]?
  internal var StartupFailure VulkanTerminalFailure?
  internal prop StartupReleaseFailure string? { get; private set }
  private var startupWidth int32
  private var startupHeight int32
  private var startupVsync bool

  internal prop HasStartupTask bool { get -> StartupTask != nil }

  internal func TryCreateGeneration(
    spec VulkanSwapchainCreateSpec, host VulkanSurfaceHost,
    ref startupState VulkanWindowStartupState, out next VulkanSwapchainGeneration?,
    out surfaceLost bool, out frameFailureRetryable bool) bool {
    next = nil
    surfaceLost = false
    frameFailureRetryable = false
    if startupState == VulkanWindowStartupState.Pending {
      var stale VulkanSwapchainGeneration?
      if let pending = StartupTask {
        if !pending.IsCompleted {
          frameFailureRetryable = true
          return false
        }
        StartupTask = nil
        var completed VulkanSwapchainCreationResult
        try { completed = pending.GetAwaiter().GetResult() } catch (e Exception) {
          startupState = VulkanWindowStartupState.None
          StartupReleaseFailure ??= e.Message
          rethrow
        }
        if let err = completed.Failure {
          if err is ExternalException { ExceptionDispatchInfo.Capture(err).Throw() }
          startupState = VulkanWindowStartupState.None
          if err is GraphicsUnavailableException || err is InvalidOperationException
            || err is PlatformNotSupportedException || err is DllNotFoundException
            || err is EntryPointNotFoundException {
            StartupFailure = VulkanTerminalFailure(err, false)
            return false
          }
          ExceptionDispatchInfo.Capture(err).Throw()
        }
        next = completed.Generation
        if startupWidth == spec.Width && startupHeight == spec.Height && startupVsync == spec.Vsync {
          if completed.SurfaceLost {
            surfaceLost = true
            return false
          }
          if next != nil { startupState = VulkanWindowStartupState.Ready }
          return true
        }
        stale = next
        next = nil
      }
      startupWidth = spec.Width
      startupHeight = spec.Height
      startupVsync = spec.Vsync
      var bgSpec = spec
      bgSpec.IsPopup = false
      bgSpec.OldSwapchain = stale?.Handle ?? VkSwapchainKHR.Null
      bgSpec.PreviousComposition = stale?.Composition
      StartupTask = Task.Run[VulkanSwapchainCreationResult](() -> {
        try {
          VulkanWindowTarget.SecondaryStartupForTest?.Invoke()
          return CreateGeneration(bgSpec)
        } catch (err Exception) { return VulkanSwapchainCreationResult{ Failure: err } }
        finally { try { stale?.Dispose() } finally { host.Wake() } }
      })
      frameFailureRetryable = true
      return false
    }
    let created = CreateGeneration(spec)
    next = created.Generation
    surfaceLost = created.SurfaceLost
    return !surfaceLost
  }

  internal func DrainStartup(host VulkanSurfaceHost, afterDeviceLoss bool = false) bool {
    guard let pending = StartupTask else { return true }
    if !pending.IsCompleted && !afterDeviceLoss { return false }
    StartupTask = nil
    var unused VulkanSwapchainGeneration?
    try { unused = pending.GetAwaiter().GetResult().Generation } catch (e Exception) {
      StartupReleaseFailure ??= e.Message
      return true
    }
    guard let cur = unused else { return true }
    if afterDeviceLoss {
      StartupReleaseFailure ??= cur.DisposeAfterDeviceLoss()
      return true
    }
    StartupTask = Task.Run[VulkanSwapchainCreationResult](() -> {
      try {
        cur.Dispose()
        return VulkanSwapchainCreationResult{}
      } finally { host.Wake() }
    })
    return false
  }

  internal func WaitForStartup(timeoutMs int32) bool ->
    if let pending = StartupTask { pending.Wait(timeoutMs) } else { true }

  shared {
    internal func CreateGeneration(spec VulkanSwapchainCreateSpec) VulkanSwapchainCreationResult {
      guard let sel = QuerySelection(spec.InstanceDispatch, spec.PhysicalDevice, spec.PresentFamilyIndex,
        spec.Surface, spec.Vsync, spec.Transparent, spec.AllowInherited, spec.SwapchainMutableFormat) else {
        return VulkanSwapchainCreationResult{ SurfaceLost: true }
      }
      let alphaUnavail = sel.CompositeAlpha == VkCompositeAlphaFlagBitsKHR(0)
      let opaquePopup = spec.IsPopup && (!spec.Transparent || alphaUnavail)
      let alpha = alphaUnavail
        ? SelectCompositeAlpha(sel.Capabilities.supportedCompositeAlpha, false) : sel.CompositeAlpha
      vkCheck(alpha != VkCompositeAlphaFlagBitsKHR(0), "No supported composite alpha mode")
      let reqExt = VkExtent2D{ width: uint32(spec.Width), height: uint32(spec.Height) }
      let swapStart = spec.Diagnostics != nil || FrameRecorder.Current != nil
        ? uint64(System.Diagnostics.Stopwatch.GetTimestamp()) : 0uL
      var comp VulkanCompositionPresentation?
      if (spec.Transparent || spec.LiveResize) && !spec.IsPopup && spec.Hwnd != nint(0)
        && reqExt.width > 0u && reqExt.height > 0u {
        if let active = spec.Runtime {
          comp = VulkanCompositionPresentation.TryCreate(
            active, spec.Hwnd, reqExt, spec.Vsync, !spec.Transparent, spec.PreviousComposition,
            spec.WindowObjectAccounting)
        }
      }
      let ptCode = comp != nil ? 0u : VulkanPreTransform.Code(VulkanPreTransform.Select(sel.Capabilities))
      let extent = comp != nil ? reqExt
        : VulkanSwapchainGeneration.ResolveExtent(sel.Capabilities, reqExt, spec.PreferExtent, ptCode)
      if extent.width == 0u || extent.height == 0u {
        comp?.Dispose()
        return VulkanSwapchainCreationResult{}
      }
      let format = comp != nil
        ? VkSurfaceFormatKHR{
            format: VkConstants.VK_FORMAT_B8G8R8A8_UNORM,
            colorSpace: VkConstants.VK_COLOR_SPACE_SRGB_NONLINEAR_KHR,
          }
        : sel.Format
      let isTransparent = spec.Transparent && (comp != nil || !alphaUnavail)
      let opaqueClear = comp != nil ? !spec.Transparent : opaquePopup || (spec.Transparent && alphaUnavail)
      var next VulkanSwapchainGeneration
      try {
        next = VulkanSwapchainGeneration(
          spec.Device, spec.Dispatch, spec.Surface, sel.Capabilities, format, sel.PresentMode,
          extent, alpha, spec.OldSwapchain, spec.GenerationId,
          spec.SwapchainMaintenanceVariant != VulkanSwapchainMaintenanceVariant.None,
          spec.WindowObjectAccounting, spec.Diagnostics, opaqueClear: opaqueClear, transparent: isTransparent,
          minimumImageCount: spec.PreferMinimumImageCount
            && sel.PresentMode == VkConstants.VK_PRESENT_MODE_FIFO_KHR,
          nativeGraphicsFamilyIndex: spec.GraphicsFamilyIndex, nativePresentFamilyIndex: spec.PresentFamilyIndex,
          composition: comp, persistentPresentation: OperatingSystem.IsMacOS())
      } catch {
        comp?.Dispose()
        rethrow
      }
      spec.OnFirstSwapchain(swapStart)
      return VulkanSwapchainCreationResult{ Generation: next }
    }

    private func QuerySurfaceArray[T unmanaged](
      pd VkPhysicalDevice, surface VkSurfaceKHR,
      fn unmanaged[Cdecl](VkPhysicalDevice, VkSurfaceKHR, *uint32, *T) -> VkResult,
      label string, out count uint32) ([]T)? {
      count = 0u
      var r = fn(pd, surface, &count, nil)
      if r == VkConstants.VK_ERROR_SURFACE_LOST_KHR { return nil }
      vkCheck(r == VkConstants.VK_SUCCESS && count != 0u, "Surface ${label}s unavailable: $r")
      var items = [int32(count)]T
      while true {
        fixed p *T = items { r = fn(pd, surface, &count, p) }
        if r != VkConstants.VK_INCOMPLETE { break }
        count = 0u
        r = fn(pd, surface, &count, nil)
        if r != VkConstants.VK_SUCCESS { break }
        if int32(count) > items.Length { items = [int32(count)]T }
      }
      if r == VkConstants.VK_ERROR_SURFACE_LOST_KHR { return nil }
      vkCheck(r == VkConstants.VK_SUCCESS, "Surface $label query failed: $r")
      return items
    }

    internal func QuerySelection(
      inst VkInstanceDispatch, pd VkPhysicalDevice, presentFamily uint32, surface VkSurfaceKHR,
      requestedVsync bool, transparent bool, allowInherited bool,
      swapchainMutableFormat bool) VulkanWindowTargetSelection? {
      var support = VkConstants.VK_FALSE
      let sr = inst.vkGetPhysicalDeviceSurfaceSupportKHR(pd, presentFamily, surface, &support)
      if sr == VkConstants.VK_ERROR_SURFACE_LOST_KHR { return nil }
      vkCheck(sr == VkConstants.VK_SUCCESS && support == VkConstants.VK_TRUE, "Queue lacks surface support")
      guard let caps = QuerySurfaceCapabilities(inst, pd, surface) else { return nil }
      vkCheck((caps.supportedUsageFlags & uint32(VkConstants.VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT)) != 0u,
        "Surface lacks color attachment support")
      guard let formats = QuerySurfaceArray[VkSurfaceFormatKHR](
        pd, surface, inst.vkGetPhysicalDeviceSurfaceFormatsKHR, "format", out var formatCount) else {
        return nil
      }
      var selFmt = VkSurfaceFormatKHR{}
      fixed p *VkSurfaceFormatKHR = formats {
        vkCheck(SelectEncodedFormat(p, formatCount, swapchainMutableFormat, out selFmt),
          "Surface lacks supported UNORM/mutable format")
      }
      var fmtProps = VkFormatProperties{}
      let encFmt = switch selFmt.format {
        case VkConstants.VK_FORMAT_R8G8B8A8_SRGB: VkConstants.VK_FORMAT_R8G8B8A8_UNORM
        case VkConstants.VK_FORMAT_B8G8R8A8_SRGB: VkConstants.VK_FORMAT_B8G8R8A8_UNORM
        default: selFmt.format
      }
      inst.vkGetPhysicalDeviceFormatProperties(pd, encFmt, &fmtProps)
      let reqEnc = uint32(VkConstants.VK_FORMAT_FEATURE_COLOR_ATTACHMENT_BIT)
        | uint32(VkConstants.VK_FORMAT_FEATURE_COLOR_ATTACHMENT_BLEND_BIT)
        | uint32(VkConstants.VK_FORMAT_FEATURE_BLIT_SRC_BIT)
      vkCheck((fmtProps.optimalTilingFeatures & reqEnc) == reqEnc, "Surface format lacks blend/blit support")
      var rgbaProps = VkFormatProperties{}
      inst.vkGetPhysicalDeviceFormatProperties(pd, VkConstants.VK_FORMAT_R8G8B8A8_UNORM, &rgbaProps)
      let reqRgba = uint32(VkConstants.VK_FORMAT_FEATURE_SAMPLED_IMAGE_BIT)
        | uint32(VkConstants.VK_FORMAT_FEATURE_SAMPLED_IMAGE_FILTER_LINEAR_BIT)
        | uint32(VkConstants.VK_FORMAT_FEATURE_STORAGE_IMAGE_BIT)
        | uint32(VkConstants.VK_FORMAT_FEATURE_BLIT_DST_BIT)
      vkCheck((rgbaProps.optimalTilingFeatures & reqRgba) == reqRgba, "RGBA8 lacks backdrop pyramid support")
      guard let modes = QuerySurfaceArray[VkPresentModeKHR](
        pd, surface, inst.vkGetPhysicalDeviceSurfacePresentModesKHR, "present mode", out var modeCount) else {
        return nil
      }
      var hasImm = false
      var hasMail = false
      var hasFifo = false
      for i in 0 ... int32(modeCount) {
        let m = modes[i]
        if m == VkConstants.VK_PRESENT_MODE_IMMEDIATE_KHR { hasImm = true }
        else if m == VkConstants.VK_PRESENT_MODE_MAILBOX_KHR { hasMail = true }
        else if m == VkConstants.VK_PRESENT_MODE_FIFO_KHR { hasFifo = true }
      }
      vkCheck(VulkanPresentModeSelector.TrySelect(requestedVsync, hasImm, hasMail, hasFifo, out var mode),
        "FIFO present mode unavailable")
      let alpha = SelectCompositeAlpha(caps.supportedCompositeAlpha, transparent, allowInherited)
      return VulkanWindowTargetSelection{
        Capabilities: caps, Format: selFmt, PresentMode: mode, CompositeAlpha: alpha,
      }
    }

    internal func QuerySurfaceCapabilities(
      inst VkInstanceDispatch, pd VkPhysicalDevice, surface VkSurfaceKHR) VkSurfaceCapabilitiesKHR? {
      var caps VkSurfaceCapabilitiesKHR
      let r = inst.vkGetPhysicalDeviceSurfaceCapabilitiesKHR(pd, surface, &caps)
      if r == VkConstants.VK_ERROR_SURFACE_LOST_KHR { return nil }
      vkCheck(r == VkConstants.VK_SUCCESS, "Surface capabilities query failed: $r")
      if let hook = VulkanWindowTarget.CompositeAlphaForTest {
        caps.supportedCompositeAlpha = hook(caps.supportedCompositeAlpha)
      }
      return caps
    }

    internal func SelectEncodedFormat(
      formats *VkSurfaceFormatKHR, count uint32, swapchainMutableFormat bool,
      out selected VkSurfaceFormatKHR) bool {
      let srgb = VkConstants.VK_COLOR_SPACE_SRGB_NONLINEAR_KHR
      selected = VkSurfaceFormatKHR{}
      if count == 0u { return false }
      if count == 1u && formats[0].format == VkConstants.VK_FORMAT_UNDEFINED {
        if formats[0].colorSpace != srgb { return false }
        selected = VkSurfaceFormatKHR{ format: VkConstants.VK_FORMAT_B8G8R8A8_UNORM, colorSpace: srgb }
        return true
      }
      let prefs = swapchainMutableFormat
        ? []VkFormat{
            VkConstants.VK_FORMAT_B8G8R8A8_UNORM, VkConstants.VK_FORMAT_R8G8B8A8_UNORM,
            VkConstants.VK_FORMAT_B8G8R8A8_SRGB, VkConstants.VK_FORMAT_R8G8B8A8_SRGB,
          }
        : []VkFormat{ VkConstants.VK_FORMAT_B8G8R8A8_UNORM, VkConstants.VK_FORMAT_R8G8B8A8_UNORM }
      for target in prefs {
        for i in 0 ... int32(count) {
          if formats[i].format == target && formats[i].colorSpace == srgb {
            selected = formats[i]
            return true
          }
        }
      }
      return false
    }

    internal func SelectCompositeAlpha(
      supported VkCompositeAlphaFlagsKHR, transparent bool,
      allowInherited bool = false) VkCompositeAlphaFlagBitsKHR {
      let pre = VkConstants.VK_COMPOSITE_ALPHA_PRE_MULTIPLIED_BIT_KHR
      let inh = VkConstants.VK_COMPOSITE_ALPHA_INHERIT_BIT_KHR
      let candidates = transparent
        ? (allowInherited ? []VkCompositeAlphaFlagBitsKHR{ pre, inh } : []VkCompositeAlphaFlagBitsKHR{ pre })
        : []VkCompositeAlphaFlagBitsKHR{
            VkConstants.VK_COMPOSITE_ALPHA_OPAQUE_BIT_KHR, pre,
            VkConstants.VK_COMPOSITE_ALPHA_POST_MULTIPLIED_BIT_KHR, inh,
          }
      for bit in candidates { if (supported & uint32(bit)) != 0u { return bit } }
      return VkCompositeAlphaFlagBitsKHR(0)
    }
  }
}
