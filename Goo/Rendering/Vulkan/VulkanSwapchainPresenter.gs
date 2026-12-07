package Goo

import System
import System.Runtime.ExceptionServices
import System.Runtime.InteropServices
import System.Threading.Tasks

internal unsafe class VulkanSwapchainPresenter {
  internal var StartupTask Task[VulkanSwapchainCreationResult]?
  internal var StartupFailure VulkanTerminalFailure?
  internal prop StartupReleaseFailure string? { get; private set; }
  private var startupWidth int32
  private var startupHeight int32
  private var startupVsync bool

  internal prop HasStartupTask bool{
    get -> StartupTask != nil
  }

  internal func TryCreateGeneration(
    device VkDevice,
    dispatch VkDeviceDispatch,
    instanceDispatch VkInstanceDispatch,
    physicalDevice VkPhysicalDevice,
    surface VkSurfaceKHR,
    graphicsFamilyIndex uint32,
    presentFamilyIndex uint32,
    swapchainMutableFormat bool,
    swapchainMaintenanceVariant VulkanSwapchainMaintenanceVariant,
    windowObjectAccounting VulkanObjectAccounting?,
    diagnostics VulkanDiagnostics?,
    host VulkanSurfaceHost,
    runtime VulkanSharedRuntime?,
    oldSwapchain VkSwapchainKHR,
    previousComposition VulkanCompositionPresentation?,
    generationId uint64,
    width int32,
    height int32,
    vsync bool,
    ref startupState VulkanWindowStartupState,
    out next VulkanSwapchainGeneration?,
    out surfaceLost bool,
    out frameFailureRetryable bool,
    onFirstSwapchain Action[uint64]) bool {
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
          try { completed = pending.GetAwaiter().GetResult() }
          catch (error Exception) {
            startupState = VulkanWindowStartupState.None
            StartupReleaseFailure ??= error.Message
            rethrow
          }
          if let error = completed.Failure {
            if error is ExternalException { ExceptionDispatchInfo.Capture(error).Throw() }
            startupState = VulkanWindowStartupState.None
            if error is GraphicsUnavailableException || error is InvalidOperationException
              || error is PlatformNotSupportedException || error is DllNotFoundException || error is EntryPointNotFoundException {
              StartupFailure = VulkanTerminalFailure(error, false)
              return false
            }
            ExceptionDispatchInfo.Capture(error).Throw()
          }
          next = completed.Generation
          if startupWidth == width && startupHeight == height && startupVsync == vsync {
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
        startupWidth = width
        startupHeight = height
        startupVsync = vsync
        let requestedVsync = vsync
        let transparent = host.Transparent
        let allowInherited = host.AllowInheritedCompositeAlpha
        let preferExtent = host.PreferRequestedFramebufferExtent
        let preferMinimumImageCount = host.PreferMinimumSwapchainImageCount
        let hwnd = host.WindowsPresentationHandle
        StartupTask = Task.Run[VulkanSwapchainCreationResult](() -> {
          try {
            if let probe = VulkanWindowTarget.SecondaryStartupForTest { probe() }
            return CreateGeneration(
              device,
              dispatch,
              instanceDispatch,
              physicalDevice,
              surface,
              graphicsFamilyIndex,
              presentFamilyIndex,
              swapchainMutableFormat,
              swapchainMaintenanceVariant,
              windowObjectAccounting,
              diagnostics,
              runtime,
              width,
              height,
              requestedVsync,
              transparent,
              allowInherited,
              preferExtent,
              preferMinimumImageCount,
              false,
              hwnd,
              generationId,
              stale?.Handle ?? VkSwapchainKHR.Null,
              stale?.Composition,
              onFirstSwapchain)
          } catch (error Exception) {
            return VulkanSwapchainCreationResult{Failure: error}
          } finally {
            try { stale?.Dispose() } finally { host.Wake() }
          }
        })
        frameFailureRetryable = true
        return false
      }
      let created = CreateGeneration(
        device,
        dispatch,
        instanceDispatch,
        physicalDevice,
        surface,
        graphicsFamilyIndex,
        presentFamilyIndex,
        swapchainMutableFormat,
        swapchainMaintenanceVariant,
        windowObjectAccounting,
        diagnostics,
        runtime,
        width,
        height,
        vsync,
        host.Transparent,
        host.AllowInheritedCompositeAlpha,
        host.PreferRequestedFramebufferExtent,
        host.PreferMinimumSwapchainImageCount,
        host.IsPopup,
        host.WindowsPresentationHandle,
        generationId,
        oldSwapchain,
        previousComposition,
        onFirstSwapchain)
      next = created.Generation
      if created.SurfaceLost {
        surfaceLost = true
        return false
      }
      return true
    }

  internal func DrainStartup(host VulkanSurfaceHost, afterDeviceLoss bool = false) bool {
    guard let pending = StartupTask else { return true }
    if !pending.IsCompleted && !afterDeviceLoss { return false }
    StartupTask = nil
    var unused VulkanSwapchainGeneration?
    try { unused = pending.GetAwaiter().GetResult().Generation }
    catch (error Exception) {
      StartupReleaseFailure ??= error.Message
      return true
    }
    if let current = unused {
      if afterDeviceLoss {
        let failure = current.DisposeAfterDeviceLoss()
        StartupReleaseFailure ??= failure
        return true
      }
      StartupTask = Task.Run[VulkanSwapchainCreationResult](() -> {
        try {
          current.Dispose()
          return VulkanSwapchainCreationResult{}
        } finally { host.Wake() }
      })
      return false
    }
    return true
  }

  internal func WaitForStartup(timeoutMs int32) bool {
    guard let pending = StartupTask else { return true }
    return pending.Wait(timeoutMs)
  }

  shared {
    internal func CreateGeneration(
      device VkDevice,
      dispatch VkDeviceDispatch,
      instanceDispatch VkInstanceDispatch,
      physicalDevice VkPhysicalDevice,
      surface VkSurfaceKHR,
      graphicsFamilyIndex uint32,
      presentFamilyIndex uint32,
      swapchainMutableFormat bool,
      swapchainMaintenanceVariant VulkanSwapchainMaintenanceVariant,
      windowObjectAccounting VulkanObjectAccounting?,
      diagnostics VulkanDiagnostics?,
      runtime VulkanSharedRuntime?,
      width int32,
      height int32,
      requestedVsync bool,
      transparent bool,
      allowInherited bool,
      preferExtent bool,
      preferMinimumImageCount bool,
      isPopup bool,
      hwnd nint,
      generationId uint64,
      oldSwapchain VkSwapchainKHR,
      previousComposition VulkanCompositionPresentation?,
      onFirstSwapchain Action[uint64]) VulkanSwapchainCreationResult {
        guard let selection = QuerySelection(
          instanceDispatch,
          physicalDevice,
          presentFamilyIndex,
          surface,
          requestedVsync,
          transparent,
          allowInherited,
          swapchainMutableFormat) else {
          return VulkanSwapchainCreationResult{SurfaceLost: true}
        }
        let alphaUnavailable = selection.CompositeAlpha == VkCompositeAlphaFlagBitsKHR(0)
        let opaquePopup = isPopup && (!transparent || alphaUnavailable)
        let compositeAlpha = if alphaUnavailable {
          SelectCompositeAlpha(selection.Capabilities.supportedCompositeAlpha, false)
        } else { selection.CompositeAlpha }
        if compositeAlpha == VkCompositeAlphaFlagBitsKHR(0) {
          throw InvalidOperationException("Vulkan surface has no supported composite alpha mode")
        }

        let requestedExtent = VkExtent2D{width: uint32(width), height: uint32(height)}
        let swapStart = if diagnostics != nil || FrameRecorder.Current != nil {
          uint64(System.Diagnostics.Stopwatch.GetTimestamp())
        } else {
          0uL
        }
        var composition VulkanCompositionPresentation?
        if transparent && !isPopup && hwnd != nint(0)
          && requestedExtent.width > 0u && requestedExtent.height > 0u {
          if let active = runtime {
            composition = VulkanCompositionPresentation.TryCreate(
              active, hwnd, requestedExtent, requestedVsync, previousComposition, windowObjectAccounting)
          }
        }
        let extent = if composition != nil {
          requestedExtent
        } else {
          VulkanSwapchainGeneration.ResolveExtent(selection.Capabilities, requestedExtent, preferExtent)
        }
        if extent.width == 0u || extent.height == 0u {
          composition?.Dispose()
          return VulkanSwapchainCreationResult{}
        }
        if OperatingSystem.IsWindows() && transparent && !isPopup
          && VulkanDiagnostics.Enabled {
          Console.Error.WriteLine(if composition != nil {
            "Goo Windows presentation: DirectComposition, topmost=FALSE, D3D11 shared texture and fence"
          } else { "Goo Windows presentation: Vulkan swapchain fallback, interop unavailable" })
        }
        let format = if composition != nil {
          VkSurfaceFormatKHR{
            format: VkConstants.VK_FORMAT_B8G8R8A8_UNORM,
            colorSpace: VkConstants.VK_COLOR_SPACE_SRGB_NONLINEAR_KHR,
          }
        } else { selection.Format }
        let isTransparent = composition != nil || (transparent && !alphaUnavailable)
        let opaqueClear = composition == nil && (opaquePopup || (transparent && alphaUnavailable))
        var next VulkanSwapchainGeneration
        try {
          next = VulkanSwapchainGeneration(device, dispatch, surface, selection.Capabilities,
            format, selection.PresentMode, extent,
            compositeAlpha, oldSwapchain, generationId,
            swapchainMaintenanceVariant != VulkanSwapchainMaintenanceVariant.None,
            windowObjectAccounting, diagnostics,
            opaqueClear: opaqueClear,
            transparent: isTransparent,
            minimumImageCount: preferMinimumImageCount
              && selection.PresentMode == VkConstants.VK_PRESENT_MODE_FIFO_KHR,
            nativeGraphicsFamilyIndex: graphicsFamilyIndex,
            nativePresentFamilyIndex: presentFamilyIndex,
            composition: composition,
            persistentPresentation: OperatingSystem.IsMacOS())
        } catch {
          composition?.Dispose()
          rethrow
        }
        onFirstSwapchain(swapStart)
        return VulkanSwapchainCreationResult{Generation: next}
      }

    internal func QuerySelection(
      instanceDispatch VkInstanceDispatch,
      physicalDevice VkPhysicalDevice,
      presentFamilyIndex uint32,
      surface VkSurfaceKHR,
      requestedVsync bool,
      transparent bool,
      allowInherited bool,
      swapchainMutableFormat bool) VulkanWindowTargetSelection? {
        var support VkBool32 = VkConstants.VK_FALSE
        let surfaceSupport = instanceDispatch.vkGetPhysicalDeviceSurfaceSupportKHR
        let supportResult = surfaceSupport(physicalDevice, presentFamilyIndex, surface, &support)
        if supportResult == VkConstants.VK_ERROR_SURFACE_LOST_KHR { return nil }
        if supportResult != VkConstants.VK_SUCCESS || support != VkConstants.VK_TRUE {
          throw InvalidOperationException("Vulkan selected queue does not support the SDL surface")
        }
        guard let capabilities = QuerySurfaceCapabilities(instanceDispatch, physicalDevice, surface) else { return nil }
        if (capabilities.supportedUsageFlags & uint32(VkConstants.VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT)) == 0u {
          throw InvalidOperationException("Vulkan surface does not support color attachment swapchain images")
        }
        var formatCount uint32 = 0u
        let getFormats = instanceDispatch.vkGetPhysicalDeviceSurfaceFormatsKHR
        let formatCountResult = getFormats(physicalDevice, surface, &formatCount, nil)
        if formatCountResult == VkConstants.VK_ERROR_SURFACE_LOST_KHR {
          return nil
        }
        if formatCountResult != VkConstants.VK_SUCCESS || formatCount == 0u {
          throw InvalidOperationException("Vulkan surface formats are unavailable: " + formatCountResult.ToString())
        }
        let initialFormats * VkSurfaceFormatKHR = stackalloc[int32(formatCount)]VkSurfaceFormatKHR
        var formats = Span[VkSurfaceFormatKHR](initialFormats, int32(formatCount))
        var formatResult VkResult
        while true {
          fixed values * VkSurfaceFormatKHR = formats {
            formatResult = getFormats(physicalDevice, surface, &formatCount, values)
          }
          if formatResult != VkConstants.VK_INCOMPLETE { break }
          formatCount = 0u
          formatResult = getFormats(physicalDevice, surface, &formatCount, nil)
          if formatResult != VkConstants.VK_SUCCESS { break }
          if formatCount > uint32(formats.Length) {
            formats = Span[VkSurfaceFormatKHR]([int32(formatCount)]VkSurfaceFormatKHR)
          }
        }
        if formatResult == VkConstants.VK_ERROR_SURFACE_LOST_KHR {
          return nil
        }
        if formatResult != VkConstants.VK_SUCCESS {
          throw InvalidOperationException("Vulkan surface format query failed: " + formatResult.ToString())
        }
        var selectedFormat VkSurfaceFormatKHR = VkSurfaceFormatKHR{}
        fixed values * VkSurfaceFormatKHR = formats {
          if !SelectEncodedFormat(values, formatCount, swapchainMutableFormat, out selectedFormat) {
            throw InvalidOperationException("Vulkan surface requires an sRGB-nonlinear UNORM format or VK_KHR_swapchain_mutable_format for an encoded UNORM view")
          }
        }
        var formatProperties = VkFormatProperties{}
        let getFormatProperties = instanceDispatch.vkGetPhysicalDeviceFormatProperties
        getFormatProperties(
          physicalDevice,
          switch selectedFormat.format {
            case VkConstants.VK_FORMAT_R8G8B8A8_SRGB: VkConstants.VK_FORMAT_R8G8B8A8_UNORM
            case VkConstants.VK_FORMAT_B8G8R8A8_SRGB: VkConstants.VK_FORMAT_B8G8R8A8_UNORM
            default: selectedFormat.format
          },
          &formatProperties)
        let requiredFormatFeatures = uint32(VkConstants.VK_FORMAT_FEATURE_COLOR_ATTACHMENT_BIT)
          | uint32(VkConstants.VK_FORMAT_FEATURE_COLOR_ATTACHMENT_BLEND_BIT)
        if (formatProperties.optimalTilingFeatures & requiredFormatFeatures) != requiredFormatFeatures {
          throw InvalidOperationException("Vulkan encoded surface view lacks color attachment blend support")
        }
        if (formatProperties.optimalTilingFeatures & uint32(VkConstants.VK_FORMAT_FEATURE_BLIT_SRC_BIT)) == 0u {
          throw InvalidOperationException("Vulkan swapchain format lacks blit source support")
        }
        var rgbaProperties = VkFormatProperties{}
        getFormatProperties(physicalDevice, VkConstants.VK_FORMAT_R8G8B8A8_UNORM, &rgbaProperties)
        let requiredRgbaFeatures = uint32(VkConstants.VK_FORMAT_FEATURE_SAMPLED_IMAGE_BIT)
          | uint32(VkConstants.VK_FORMAT_FEATURE_SAMPLED_IMAGE_FILTER_LINEAR_BIT)
          | uint32(VkConstants.VK_FORMAT_FEATURE_STORAGE_IMAGE_BIT)
          | uint32(VkConstants.VK_FORMAT_FEATURE_BLIT_DST_BIT)
        if (rgbaProperties.optimalTilingFeatures & requiredRgbaFeatures) != requiredRgbaFeatures {
          throw InvalidOperationException("Vulkan R8G8B8A8_UNORM lacks storage/blit backdrop pyramid support")
        }
        var modeCount uint32 = 0u
        let getModes = instanceDispatch.vkGetPhysicalDeviceSurfacePresentModesKHR
        let modeCountResult = getModes(physicalDevice, surface, &modeCount, nil)
        if modeCountResult == VkConstants.VK_ERROR_SURFACE_LOST_KHR {
          return nil
        }
        if modeCountResult != VkConstants.VK_SUCCESS || modeCount == 0u {
          throw InvalidOperationException("Vulkan surface present modes are unavailable: " + modeCountResult.ToString())
        }
        let initialModes * VkPresentModeKHR = stackalloc[int32(modeCount)]VkPresentModeKHR
        var modes = Span[VkPresentModeKHR](initialModes, int32(modeCount))
        var modeResult VkResult
        while true {
          fixed values * VkPresentModeKHR = modes {
            modeResult = getModes(physicalDevice, surface, &modeCount, values)
          }
          if modeResult != VkConstants.VK_INCOMPLETE { break }
          modeCount = 0u
          modeResult = getModes(physicalDevice, surface, &modeCount, nil)
          if modeResult != VkConstants.VK_SUCCESS { break }
          if modeCount > uint32(modes.Length) {
            modes = Span[VkPresentModeKHR]([int32(modeCount)]VkPresentModeKHR)
          }
        }
        if modeResult == VkConstants.VK_ERROR_SURFACE_LOST_KHR {
          return nil
        }
        if modeResult != VkConstants.VK_SUCCESS {
          throw InvalidOperationException("Vulkan surface present mode query failed: " + modeResult.ToString())
        }
        var hasImmediate = false
        var hasMailbox = false
        var hasFifo = false
        var modeIndex uint32 = 0u
        while modeIndex < modeCount {
          let mode = modes[int32(modeIndex)]
          if mode == VkConstants.VK_PRESENT_MODE_IMMEDIATE_KHR {
            hasImmediate = true
          } else if mode == VkConstants.VK_PRESENT_MODE_MAILBOX_KHR {
            hasMailbox = true
          } else if mode == VkConstants.VK_PRESENT_MODE_FIFO_KHR {
            hasFifo = true
          }
          modeIndex = modeIndex + 1u
        }
        var presentMode VkPresentModeKHR
        if !VulkanPresentModeSelector.TrySelect(
          requestedVsync,
          hasImmediate,
          hasMailbox,
          hasFifo,
          out presentMode) {
            throw InvalidOperationException("Vulkan FIFO present mode is unavailable")
          }
        let compositeAlpha = SelectCompositeAlpha(
          capabilities.supportedCompositeAlpha,
          transparent,
          allowInherited)
        return VulkanWindowTargetSelection{
          Capabilities: capabilities,
          Format: selectedFormat,
          PresentMode: presentMode,
          CompositeAlpha: compositeAlpha,
        }
      }

    internal func QuerySurfaceCapabilities(
      instanceDispatch VkInstanceDispatch,
      physicalDevice VkPhysicalDevice,
      surface VkSurfaceKHR) VkSurfaceCapabilitiesKHR? {
        var capabilities VkSurfaceCapabilitiesKHR
        let getCapabilities = instanceDispatch.vkGetPhysicalDeviceSurfaceCapabilitiesKHR
        let result = getCapabilities(physicalDevice, surface, &capabilities)
        if result == VkConstants.VK_ERROR_SURFACE_LOST_KHR { return nil }
        if result != VkConstants.VK_SUCCESS {
          throw InvalidOperationException("Vulkan surface capabilities query failed: " + result.ToString())
        }
        if let probe = VulkanWindowTarget.CompositeAlphaForTest {
          capabilities.supportedCompositeAlpha = probe(capabilities.supportedCompositeAlpha)
        }
        return capabilities
      }

    internal func SelectEncodedFormat(
      formats * VkSurfaceFormatKHR,
      count uint32,
      swapchainMutableFormat bool,
      out selected VkSurfaceFormatKHR) bool {
        selected = VkSurfaceFormatKHR{}
        if count == 0u {
          return false
        }
        if count == 1u && formats[0].format == VkConstants.VK_FORMAT_UNDEFINED {
          if formats[0].colorSpace != VkConstants.VK_COLOR_SPACE_SRGB_NONLINEAR_KHR {
            return false
          }
          selected.format = VkConstants.VK_FORMAT_B8G8R8A8_UNORM
          selected.colorSpace = VkConstants.VK_COLOR_SPACE_SRGB_NONLINEAR_KHR
          return true
        }
        var index uint32 = 0u
        while index < count {
          if formats[index].format == VkConstants.VK_FORMAT_B8G8R8A8_UNORM
            && formats[index].colorSpace == VkConstants.VK_COLOR_SPACE_SRGB_NONLINEAR_KHR {
              selected = formats[index]
              return true
            }
          index = index + 1u
        }
        index = 0u
        while index < count {
          if formats[index].format == VkConstants.VK_FORMAT_R8G8B8A8_UNORM
            && formats[index].colorSpace == VkConstants.VK_COLOR_SPACE_SRGB_NONLINEAR_KHR {
              selected = formats[index]
              return true
            }
          index = index + 1u
        }
        if swapchainMutableFormat {
          index = 0u
          while index < count {
            if (formats[index].format == VkConstants.VK_FORMAT_B8G8R8A8_SRGB
              || formats[index].format == VkConstants.VK_FORMAT_R8G8B8A8_SRGB)
              && formats[index].colorSpace == VkConstants.VK_COLOR_SPACE_SRGB_NONLINEAR_KHR {
                selected = formats[index]
                return true
              }
            index++
          }
        }
        return false
      }

    internal func SelectCompositeAlpha(
      supported VkCompositeAlphaFlagsKHR,
      transparent bool,
      allowInherited bool = false) VkCompositeAlphaFlagBitsKHR {
        if transparent {
          if (supported & uint32(VkConstants.VK_COMPOSITE_ALPHA_PRE_MULTIPLIED_BIT_KHR)) != 0u {
            return VkConstants.VK_COMPOSITE_ALPHA_PRE_MULTIPLIED_BIT_KHR
          }
          if allowInherited && (supported & uint32(VkConstants.VK_COMPOSITE_ALPHA_INHERIT_BIT_KHR)) != 0u {
            return VkConstants.VK_COMPOSITE_ALPHA_INHERIT_BIT_KHR
          }
          return VkCompositeAlphaFlagBitsKHR(0)
        }
        if (supported & uint32(VkConstants.VK_COMPOSITE_ALPHA_OPAQUE_BIT_KHR)) != 0u {
          return VkConstants.VK_COMPOSITE_ALPHA_OPAQUE_BIT_KHR
        }
        if (supported & uint32(VkConstants.VK_COMPOSITE_ALPHA_PRE_MULTIPLIED_BIT_KHR)) != 0u {
          return VkConstants.VK_COMPOSITE_ALPHA_PRE_MULTIPLIED_BIT_KHR
        }
        if (supported & uint32(VkConstants.VK_COMPOSITE_ALPHA_POST_MULTIPLIED_BIT_KHR)) != 0u {
          return VkConstants.VK_COMPOSITE_ALPHA_POST_MULTIPLIED_BIT_KHR
        }
        if (supported & uint32(VkConstants.VK_COMPOSITE_ALPHA_INHERIT_BIT_KHR)) != 0u {
          return VkConstants.VK_COMPOSITE_ALPHA_INHERIT_BIT_KHR
        }
        return VkCompositeAlphaFlagBitsKHR(0)
      }
  }
}
