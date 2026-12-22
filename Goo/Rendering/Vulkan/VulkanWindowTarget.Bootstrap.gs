package Goo

import Goo.Embedding
import System
import System.Diagnostics
import System.Runtime.ExceptionServices
import System.Runtime.InteropServices

internal unsafe partial class VulkanWindowTarget {
  private func ResolveDeviceProc(name string) nint ->
    VulkanDeviceBootstrap.ResolveDeviceProc(instanceDispatch, device, name)

  private func Bootstrap() {
    if let rec = FrameRecorder.Current { activeTraceId = rec.TraceId }
    var libStart = 0uL
    var libEnd = 0uL
    if !vulkanLoaded {
      let cap = diagnostics != nil || VulkanDiagnostics.Enabled || FrameRecorder.Current != nil
      if cap { libStart = uint64(Stopwatch.GetTimestamp()) }
      vkCheck(host.LoadVulkanLibrary(), "Vulkan loader initialization failed")
      vulkanLoaded = true
      getProcAddress = host.GetVulkanGetInstanceProcAddr()
      if cap { libEnd = uint64(Stopwatch.GetTimestamp()) }
    }
    vkCheck(getProcAddress != nint(0), "Vulkan global procedure lookup is unavailable")
    if let shared = VulkanSharedRuntime.TryAcquire() {
      if host.HasPresentationSurface
        && !shared.Runtime.SupportsPresentation(host.GetVulkanInstanceExtensions()) {
        shared.Release()
        throw InvalidOperationException(
          "The active headless Vulkan runtime does not support window presentation.")
      }
      runtime = shared
      ApplySharedRuntime(shared)
      if VulkanDiagnostics.StartupReportEnabled { VulkanStartupReport.Current?.ReuseRuntime() }
      let s0 = DiagnosticTimestamp()
      if host.HasPresentationSurface {
        vkCheck(TryCreateSurface(), "Vulkan surface creation failed")
        if host.DeferFirstShow() { startupState = VulkanWindowStartupState.Pending }
        else {
          var ok = VkConstants.VK_FALSE
          let r = instanceDispatch.vkGetPhysicalDeviceSurfaceSupportKHR(
            physicalDevice, presentFamilyIndex, surface, &ok)
          vkCheck(r == VkConstants.VK_SUCCESS && ok == VkConstants.VK_TRUE,
            "Vulkan shared queue does not support the SDL surface")
        }
        if host.Transparent {
          if let caps = QuerySurfaceCapabilities() {
            IsTransparent = SelectCompositeAlpha(caps.supportedCompositeAlpha,
              true, host.AllowInheritedCompositeAlpha) != VkCompositeAlphaFlagBitsKHR(0)
              || CanUseWindowsComposition(physicalDevice)
          }
        }
      }
      RecordDiagnosticTiming(VulkanDiagnosticEventIds.SurfaceCreate, VulkanDiagnosticCategories.Window, s0)
      CreateCommandResources()
    } else {
      diagnostics ??= VulkanDiagnostics.Create(VulkanDiagnostics.Enabled)
      if diagnostics != nil && objectAccounting == nil {
        objectAccounting = VulkanObjectAccounting(nil)
        sharedObjectAccounting = VulkanObjectAccounting(objectAccounting)
        windowObjectAccounting = VulkanObjectAccounting(objectAccounting)
      }
      if libStart != 0uL {
        TraceRecorder?.Duration(VulkanDiagnosticEventIds.VulkanLibrary, VulkanDiagnosticCategories.Runtime, TraceContext(),
          int64(libStart), int64(libEnd), source: "vulkan.library")
        EmitStage(VulkanDiagnosticEventIds.VulkanLibrary, VulkanDiagnosticCategories.Runtime, libStart, libEnd,
          frame: 0uL, queueVal: 0uL, submission: 0uL)
      }
      let i0 = DiagnosticTimestamp()
      vkStartInstance(getProcAddress, host, diagnostics, sharedObjectAccounting,
        out instance, out instanceDispatch, out boot.InstMaint, out boot.DebugUtilsOn,
        out validation, out boot.Messenger, out boot.MessengerMade, out boot.InstDestroyOk,
        out boot.SurfDispReady, out instExts, out var msgR)
      if boot.DebugUtilsOn && validation != nil && instance != VkInstance.Null {
        RecordDiagnosticResult(VulkanDiagnosticEventIds.ValidationMessage, msgR)
        vkCheck(msgR == VkConstants.VK_SUCCESS && boot.MessengerMade,
          "vkCreateDebugUtilsMessengerEXT failed: $msgR")
      }
      RecordDiagnosticTiming(VulkanDiagnosticEventIds.RuntimeInstance, VulkanDiagnosticCategories.Runtime, i0)
      let s0 = DiagnosticTimestamp()
      if host.HasPresentationSurface { vkCheck(TryCreateSurface(), "Vulkan surface creation failed") }
      RecordDiagnosticTiming(VulkanDiagnosticEventIds.SurfaceCreate, VulkanDiagnosticCategories.Window, s0)
      SelectPhysicalDevice()
    }
    if let active = runtime { queueMailbox = active.Runtime.QueueWorker.CreateMailbox(host) }
  }

  private func CreateCandidateRuntime() {
    let d0 = DiagnosticTimestamp()
    let sel = VulkanQueueSelection(
      queueFamilyIndex, graphicsFamilyQueueCount, presentFamilyIndex, timestampValidBits)
    var spec = VulkanSharedRuntimeInit{
      Instance: instance, InstanceDispatch: instanceDispatch, PhysicalDevice: physicalDevice,
      InstanceMaintenanceVariant: boot.InstMaint, Facts: deviceFacts, Diagnostics: diagnostics,
      DebugUtilsEnabled: boot.DebugUtilsOn, Validation: validation,
      ValidationMessenger: boot.Messenger, ValidationMessengerCreated: boot.MessengerMade,
      InstanceDestroyAvailable: boot.InstDestroyOk, ObjectAccounting: objectAccounting,
      SharedObjectAccounting: sharedObjectAccounting, Host: host, EnabledInstanceExtensions: instExts,
    }
    try {
      runtime = vkCreateDeviceRuntime(
        getProcAddress, ref spec, sel, deviceCapabilities, boot.SurfDispReady)
    } finally {
      device = spec.Device
      dispatch = spec.Dispatch
      boot.DevDestroyOk = spec.DeviceDestroyAvailable
      boot.WaitIdleAddr = spec.DeviceWaitIdleAddress
      boot.Queue = spec.GraphicsQueue
      boot.PresentQueue = spec.PresentQueue
    }
    RecordDiagnosticTiming(VulkanDiagnosticEventIds.RuntimeDevice, VulkanDiagnosticCategories.Runtime, d0)
    CreateCommandResources()
    let w = requestedWidth > 0 ? requestedWidth : Math.Max(1, host.FramebufferWidth)
    let h = requestedHeight > 0 ? requestedHeight : Math.Max(1, host.FramebufferHeight)
    vkCheck(!host.HasPresentationSurface || RecreateSwapchain(w, h, true),
      "Vulkan initial swapchain creation failed")
    CandidateStartupForTest?.Invoke(this)
    runtime!!.Runtime.Publish()
    validation = nil
    boot.Messenger = VkDebugUtilsMessengerEXT.Null
    boot.MessengerMade = false
  }

  private func TryCreateSurface() bool {
    if !host.CreateVulkanSurface(instance.Raw, out var raw) || raw == 0uL { return false }
    let s = VkSurfaceKHR(raw)
    try { windowObjectAccounting?.Allocate() } catch (_ Exception) {
      vkIgnore(() -> { host.DestroyVulkanSurface(instance.Raw, s.Raw) })
      rethrow
    }
    surface = s
    boot.SurfaceCreated = true
    return true
  }

  private func ApplySharedRuntime(shared VulkanSharedLease) {
    let o = shared.Runtime
    diagnostics = o.Diagnostics
    objectAccounting = o.ObjectAccounting
    sharedObjectAccounting = objectAccounting != nil ? VulkanObjectAccounting(objectAccounting) : nil
    windowObjectAccounting = objectAccounting != nil ? VulkanObjectAccounting(objectAccounting) : nil
    instance = o.Instance
    instanceDispatch = o.InstanceDispatch
    physicalDevice = o.PhysicalDevice
    device = o.Device
    dispatch = o.Dispatch
    queueFamilyIndex = o.GraphicsFamilyIndex
    presentFamilyIndex = o.PresentFamilyIndex
    deviceFacts = o.Facts
    memoryAllocator = o.MemoryAllocator
    imageResources = o.ImageResources
    timestampValidBits = deviceFacts.TimestampValidBits
    boot = WindowBootstrapFlags{
      InstMaint: o.InstanceMaintenanceVariant, SwapMaint: o.SwapchainMaintenanceVariant,
      InstDestroyOk: true, DevDestroyOk: true, DebugUtilsOn: o.DebugUtilsEnabled,
      WaitIdleAddr: o.DeviceWaitIdleAddress, Queue: o.GraphicsQueue, PresentQueue: o.PresentQueue,
    }
  }

  private func SelectPhysicalDevice() {
    let devs = vkEnumPhysicalDevices(instanceDispatch, instance)
    let prefLuid = !vkPreserveDeviceOrder() && OperatingSystem.IsWindows() && host.Transparent
      && host.WindowsPresentationHandle != nint(0)
      ? WindowsCompositionDevice.TryGetPreferredAdapterLuid(host.WindowsPresentationHandle) : 0uL
    let order = vkSortPhysicalDevices(
      instanceDispatch, devs, prefLuid, true, out var props, out var keepOrder)
    var picked = ""
    var rejected = ""
    var opaqueN = 0
    let prefTrans = host.Transparent && host.HasPresentationSurface
    for pass in 0 ... 2 {
      let n = pass == 0 ? devs.Length : opaqueN
      for i in 0 ... n {
        let idx = order[i]
        var deferred = false
        let reason = picked != "" ? "lower priority, not attempted"
          : TryStartPhysicalDevice(devs[idx], props[idx], prefTrans && pass == 0, out deferred)
        if deferred {
          order[opaqueN] = idx
          opaqueN++
        } else {
          var p = props[idx]
          let name = Marshal.PtrToStringUTF8(nint(&p.deviceName[0])) ?? "unknown"
          if reason == "" { picked = name }
          else { rejected += (rejected == "" ? "" : ", ") + "$name: $reason" }
        }
      }
      if picked != "" || opaqueN == 0 { break }
    }
    vkCheck(picked != "",
      "No Vulkan physical device satisfies Goo presentation requirements: $rejected")
    diagnostics?.WriteDevice(Console.Error, picked, keepOrder ? "loader" : "deviceType", rejected, "")
  }

  private func CanUseWindowsComposition(cand VkPhysicalDevice) bool ->
    OperatingSystem.IsWindows() && !host.IsPopup && host.WindowsPresentationHandle != nint(0)
      && VulkanCompositionPresentation.CanPresent(instanceDispatch, cand)

  private func TryStartPhysicalDevice(
    cand VkPhysicalDevice, props VkPhysicalDeviceProperties,
    prefTrans bool, out deferred bool) string {
    deferred = false
    let miss = vkEvalPhysicalDevice(instanceDispatch, cand, props.apiVersion,
      host.HasPresentationSurface, surface, boot.InstMaint, true, out var sel, out var caps)
    queueFamilyIndex = sel.GraphicsFamilyIndex
    graphicsFamilyQueueCount = sel.GraphicsQueueCount
    presentFamilyIndex = sel.PresentFamilyIndex
    timestampValidBits = sel.TimestampValidBits
    deviceCapabilities = caps
    boot.SwapMaint = caps.SwapchainMaintenanceVariant
    deviceFacts.SwapchainMutableFormat = caps.SwapchainMutableFormat
    deviceFacts.IncrementalPresent = caps.IncrementalPresent
    if miss != "" { return miss }
    physicalDevice = cand
    var p = props
    deviceFacts = vkBuildDeviceFacts(
      &p, timestampValidBits, caps.SwapchainMutableFormat, caps.IncrementalPresent)
    try {
      if prefTrans {
        guard let sc = QuerySurfaceCapabilities() else {
          surfaceLost = true
          throw InvalidOperationException("Vulkan surface lost during device selection")
        }
        if SelectCompositeAlpha(sc.supportedCompositeAlpha, true, host.AllowInheritedCompositeAlpha)
          == VkCompositeAlphaFlagBitsKHR(0) && !CanUseWindowsComposition(cand) {
          deferred = true
          return ""
        }
      }
      CreateCandidateRuntime()
    } catch (err Exception) {
      if VulkanDiagnostics.StartupReportEnabled { VulkanStartupReport.Current?.Exception(err) }
      let _ = TeardownResources(false)
      if let candRt = runtime {
        candRt.ReleaseAfterIdle()
        runtime = nil
      } else if device != VkDevice.Null {
        if !vkTryDestroyDevice(getProcAddress, instance, device) {
          throw InvalidOperationException("vkDestroyDevice unavailable during rollback", err)
        }
        sharedObjectAccounting?.Release()
      }
      device = VkDevice.Null
      dispatch = VkDeviceDispatch{}
      boot.DevDestroyOk = false
      boot.WaitIdleAddr = nint(0)
      memoryAllocator = nil
      diagFlags &= ~3u
      if surfaceLost || (err is ExternalException
        && err.ErrorCode == int32(VkConstants.VK_ERROR_SURFACE_LOST_KHR)) { rethrow }
      return err.Message
    }
    try {
      diagnostics?.CaptureDeviceFacts(p.apiVersion, p.driverVersion, p.vendorID, p.deviceID,
        p.deviceType, &p.deviceName[0], 1u, 1u, 1u)
    } catch (_ Exception) { }
    if diagnostics != nil {
      EmitDiag(VulkanDiagnosticEventIds.GpuTimestamp, VulkanDiagnosticCategories.Timing, 0uL, 0,
        uint64(timestampValidBits), uint64(deviceFacts.TimestampPeriod * 1000.0F), submission: 0uL)
      EmitDiag(VulkanDiagnosticEventIds.GpuTimestamp, VulkanDiagnosticCategories.Timing, 0uL, 0,
        deviceFacts.TimestampComputeAndGraphics == VkConstants.VK_TRUE ? 1uL : 0uL, 0uL, submission: 0uL)
    }
    return ""
  }

  private func CreateCommandResources() {
    let active = vkReq(runtime, "Vulkan shared runtime is unavailable")
    let rt = active.Runtime
    startupRendStart = DiagnosticTimestamp()
    memoryAllocator = rt.MemoryAllocator
    imageResources = rt.ImageResources
    if !host.Transparent && CanUseWindowsComposition(physicalDevice) {
      WindowsBackdrop.SetResizeComposition(host.WindowsPresentationHandle, true)
    }
    if let d = diagnostics {
      let ts = VulkanDiagnosticTimestampState(d, windowObjectAccounting)
      timestampState = ts
      ts.CreateTimestampQueryPool(
        device, dispatch, timestampValidBits, deviceFacts.TimestampPeriod, active)
    }
    let bufs *VkCommandBuffer = stackalloc[2]VkCommandBuffer
    let cmd = VulkanCommandFactory.CreatePoolAndAllocate(
      device, dispatch, windowObjectAccounting, queueFamilyIndex,
      uint32(VkConstants.VK_COMMAND_POOL_CREATE_TRANSIENT_BIT)
        | uint32(VkConstants.VK_COMMAND_POOL_CREATE_RESET_COMMAND_BUFFER_BIT),
      VkConstants.VK_COMMAND_BUFFER_LEVEL_PRIMARY, 2u, bufs)
    cmdPool = cmd.Pool
    cmdBufCount = cmd.BufferCount
    frameSlots.Create(device, dispatch, bufs[0], bufs[1], windowObjectAccounting, active)
    imageScene = VulkanImageScene(rt.ImageIdentityRegistry, rt.ImageResources, rt.Generation)
    var p = VkPhysicalDeviceProperties{}
    instanceDispatch.vkGetPhysicalDeviceProperties(physicalDevice, &p)
    let maxBytes = uint64(p.limits.maxTexelBufferElements) * 8uL
    let atlasBytes = VulkanDeviceBootstrap.ResolveTextAtlasByteSize(maxBytes)
    let atlasMax = VulkanDeviceBootstrap.ResolveTextAtlasMaxByteSize(maxBytes, atlasBytes)
    vkCheck(atlasBytes >= 8192uL, "Vulkan text atlas capacity is too small")
    textAtlas = VulkanTextAtlasSet(
      device, dispatch, memoryAllocator!!, atlasBytes, p.limits.maxTexelBufferElements,
      rt.PrimitiveState.TextDescriptorSetLayout, windowObjectAccounting,
      diagnostics, rt.Generation, atlasMax)
    colorGlyphAtlas = VulkanColorGlyphAtlas(
      device, dispatch, memoryAllocator!!, rt.ImageResources, rt.ImageIdentityRegistry,
      rt.Generation, windowObjectAccounting, diagnostics)
    textScene = VulkanTextScene(textAtlas!!, colorGlyphAtlas)
    RebuildFrameResources()
    if let d = diagnostics { textAtlasDiagToken = d.RegisterTextAtlasContribution() }
  }

  public func DrainStartupForRecovery() bool -> DrainStartup(false)
  public func RecoveryRuntime() VulkanSharedLease? -> runtime

  internal func ReleasePresentationForSoftware() string? {
    if let f = nativePresFailure ?? swapchainPresenter.StartupReleaseFailure { return f }
    if recoveryFailure == nil || !nativePresReleased || runtime != nil || QueueWorkPending
      || swapchainPresenter.HasStartupTask || boot.SurfaceCreated || generation != nil
      || retiredSwapchains.Count != 0 {
      return "Vulkan native presentation teardown did not finish"
    }
    Dispose()
    return disposed ? nil : "Vulkan target disposal did not finish"
  }

  public func ServiceRecoveryQueueCompletion() {
    if queueStage == QueueStageSubmit || queueStage == QueueStageSubmitRetry {
      PollQueueCompletion()
    }
    offscreenRenderer?.PollQueueCompletion()
  }

  public func RecordDeviceRecovery(r VkResult, oldGen uint64, count int32) {
    diagnostics?.AddCounter(VulkanCounterId.DeviceRecoveryCount)
    RecordDiagnosticEvent(VulkanDiagnosticEventIds.RuntimeDeviceLost, VulkanDiagnosticCategories.Recovery, 1uL, int32(r), oldGen, 0uL)
    RecordDiagnosticEvent(VulkanDiagnosticEventIds.RuntimeRecovery, VulkanDiagnosticCategories.Recovery, 0uL, 0,
      runtime?.Runtime.Generation ?? 0uL, count > 1 ? uint64(count) : 1uL)
  }

  public func RecordDeviceRecoveryFailure(r VkResult) ->
    CaptureDiagnosticFatal(int32(r), VulkanDiagnosticEventIds.RuntimeRecovery)

  private func AbandonCommon(cleanUnpub bool, recErr bool) {
    let stale = runtime
    offscreenRenderer?.AbandonForDeviceRecovery(releaseRuntime: true)
    offscreenRenderer = nil
    AbandonReadbackAfterDeviceLoss()
    if cleanUnpub && stale == nil { DestroyUnpublishedNative(true) }
    try { PrepareForDeviceRecovery() } catch (e Exception) {
      if recErr { nativePresFailure ??= e.Message }
    }
    runtime = nil
    if let lease = stale {
      try { lease.AbandonAfterDeviceLoss() } catch (e Exception) {
        if recErr { nativePresFailure ??= e.Message }
      }
    }
  }

  public func AbandonForDeviceRecovery() -> AbandonCommon(false, false)

  public func CleanupFailedDeviceRecovery() {
    try { DrainStartup(true) } catch (e Exception) { nativePresFailure ??= e.Message }
    AbandonCommon(true, true)
  }

  private func DestroyUnpublishedHandle(canDirect bool, afterLoss bool, direct Action, fallback Func[bool]) {
    var ok = false
    vkIgnore(() -> {
      if canDirect {
        direct()
        ok = true
      } else if afterLoss { ok = fallback() }
    })
    if ok { vkIgnore(() -> { sharedObjectAccounting?.Release() }) }
  }

  private func DestroyUnpublishedNative(afterLoss bool) {
    let destroyMsg = () -> {
      vkIgnore(() -> {
        vkDestroyValidationMessenger(instanceDispatch, instance, ref boot.Messenger,
          ref boot.MessengerMade, validation, sharedObjectAccounting)
      })
    }
    if afterLoss {
      let (surf, made) = (surface, boot.SurfaceCreated)
      surface = VkSurfaceKHR.Null
      boot.SurfaceCreated = false
      ReleaseSurfaceAfterLoss(made, instance, surf)
    } else { destroyMsg() }
    if device != VkDevice.Null {
      let (dev, inst) = (device, instance)
      DestroyUnpublishedHandle(boot.DevDestroyOk, afterLoss && inst != VkInstance.Null,
        () -> { dispatch.vkDestroyDevice(dev, nil) },
        () -> vkTryDestroyDevice(getProcAddress, inst, dev))
      device = VkDevice.Null
    }
    if afterLoss { destroyMsg() }
    if instance != VkInstance.Null {
      let inst = instance
      DestroyUnpublishedHandle(boot.InstDestroyOk, afterLoss,
        () -> { instanceDispatch.vkDestroyInstance(inst, nil) },
        () -> vkTryDestroyInstance(getProcAddress, inst))
      instance = VkInstance.Null
    }
  }

  private func ReleaseSurfaceAfterLoss(created bool, owner VkInstance, h VkSurfaceKHR) {
    if !created { return }
    if h == VkSurfaceKHR.Null || owner == VkInstance.Null {
      nativePresFailure ??= "Vulkan surface ownership was not recorded"
      return
    }
    try {
      host.DestroyVulkanSurface(owner.Raw, h.Raw)
      windowObjectAccounting?.Release()
    } catch (e Exception) { nativePresFailure ??= e.Message }
  }

  private func PrepareForDeviceRecovery() {
    nativePresReleased = false
    if runtime?.Runtime.QueueWorker.HasOutstandingWork == true {
      nativePresFailure ??= "Vulkan queue worker still has outstanding work"
    }
    DrainStartup(true)
    CloseExternalSessions(GpuSurfaceStatus.DeviceLost)
    startupState = VulkanWindowStartupState.None
    frameFailed = false
    recoveryPending = true
    if queueStage == QueueStagePresent {
      if queueMailbox?.TakePresentCompletion(out let r) == true {
        host.FinishNativePresent(IsPresentOk(r))
      } else { nativePresFailure ??= "Vulkan native present had not completed" }
    }
    submissionWake = nil
    queueMailbox = nil
    queueStage = QueueStageIdle
    completedSerial = 0uL
    let _ = TeardownResources(true)
    runtime = nil
    memoryAllocator = nil
    imageResources = nil
    instance = VkInstance.Null
    instanceDispatch = VkInstanceDispatch{}
    physicalDevice = VkPhysicalDevice.Null
    device = VkDevice.Null
    dispatch = VkDeviceDispatch{}
    queueFamilyIndex = 0u
    presentFamilyIndex = 0u
    graphicsFamilyQueueCount = 1u
    deviceCapabilities = VulkanDeviceCapabilities{}
    validation = nil
    timestampValidBits = 0u
    deviceFacts = VulkanSharedDeviceFacts{}
    surface = VkSurfaceKHR.Null
    boot = WindowBootstrapFlags{}
    ResetActiveFrameFields()
    recreatePending = true
    surfaceLost = false
    forceFullRedraw = true
    nativePresReleased =
      nativePresFailure == nil && swapchainPresenter.StartupReleaseFailure == nil
  }

  private func DestroyCommandPool(ignoreErrors bool) {
    let (pool, count) = (cmdPool, cmdBufCount)
    cmdPool = VkCommandPool.Null
    cmdBufCount = 0
    if pool == VkCommandPool.Null || device == VkDevice.Null { return }
    vkTry(ignoreErrors, () -> { dispatch.vkDestroyCommandPool(device, pool, nil) })
    if ignoreErrors { windowObjectAccounting?.ReleaseMany(count + 1) }
    else { for _ in 0 ... count + 1 { windowObjectAccounting?.Release() } }
  }

  public func RebuildAfterDeviceRecovery() {
    nativePresReleased = false
    Bootstrap()
    RecoveryStartupForTest?.Invoke(this)
    sceneCompiler.SetTextScene(textScene)
    sceneCompiler.SetImageScene(imageScene)
    let w = requestedWidth > 0 ? requestedWidth : framebufferWidth
    let h = requestedHeight > 0 ? requestedHeight : framebufferHeight
    if hidden { hideReleasePending = true }
    else if !StartupPending && generation == nil && w > 0 && h > 0 {
      vkCheck(RecreateSwapchain(w, h), "Vulkan swapchain recreation failed during recovery")
    }
    FinishDeviceRecovery()
  }

  public func FinishDeviceRecovery() {
    frameFailed = false
    recoveryPending = false
    forceFullRedraw = true
  }

  public func MarkRecoveryTerminal(failure VulkanTerminalFailure) {
    recoveryFailure = failure
    frameFailed = true
    recoveryPending = false
    runtime = nil
  }

  private func SealAndFlushDiag() {
    guard let d = diagnostics else { return }
    d.Seal()
    vkIgnore(() -> { d.FlushNdjson(Console.Error) })
  }

  private func RetainTerminalClose(
    r VkResult, recWait bool, v0 uint64, v1 uint64, capLive bool) {
    RemoveTextAtlasDiag()
    if recWait { RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, r) }
    RecordDiagnosticEvent(VulkanDiagnosticEventIds.WindowDestroy, VulkanDiagnosticCategories.Window, 1uL, int32(r), v0, v1)
    RetainTerminalTarget(this)
    if capLive { CaptureDiagnosticLiveMemory(VulkanDiagnosticEventIds.LiveMemory) }
    SealAndFlushDiag()
  }

  public func Dispose() {
    if disposed || QueueWorkPending || !DrainStartup() { return }
    let lostRt = runtime
    if let active = lostRt {
      if active.Runtime.Terminal {
        disposed = true
        VulkanDeviceRecoveryCoordinator.Unregister(this)
        RetainTerminalClose(active.Runtime.TerminalIdleResult, true, 0uL, 0uL, true)
        return
      }
      if active.Runtime.DeviceLost { AbandonReadbackAfterDeviceLoss() }
    }
    disposed = true
    VulkanDeviceRecoveryCoordinator.Unregister(this)
    if lostRt?.Runtime.DeviceLost == true && VulkanDeviceRecoveryCoordinator.Count > 0 {
      AbandonCommon(false, false)
      UnloadLoader()
      return
    }
    CaptureDiagnosticWsi()
    CaptureDiagnosticResources()
    CaptureDiagnosticLiveMemory(VulkanDiagnosticEventIds.LiveMemory)
    let othersLive = VulkanDeviceRecoveryCoordinator.Count > 0
    var devIdleOk = device == VkDevice.Null
    var idleR = devIdleOk ? VkConstants.VK_SUCCESS : VkConstants.VK_ERROR_INITIALIZATION_FAILED
    if device != VkDevice.Null {
      if othersLive { idleR = WaitForOwnedWorkCompletion() }
      if !othersLive || idleR == VkConstants.VK_ERROR_FEATURE_NOT_PRESENT
        || (OperatingSystem.IsMacOS() && idleR == VkConstants.VK_SUCCESS) {
        idleR = WaitDeviceIdleResult()
        devIdleOk = !othersLive && idleR == VkConstants.VK_SUCCESS
      }
    }
    RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, idleR)
    let workDone = device == VkDevice.Null || idleR == VkConstants.VK_SUCCESS
    if workDone {
      if !DrainReadbackForClose(devIdleOk) {
        disposed = false
        VulkanDeviceRecoveryCoordinator.Register(this)
        throw InvalidOperationException("Vulkan readback could not be drained during close")
      }
    } else if idleR == VkConstants.VK_ERROR_DEVICE_LOST || runtime?.Runtime.DeviceLost == true {
      AbandonReadbackAfterDeviceLoss()
    } else {
      disposed = false
      VulkanDeviceRecoveryCoordinator.Register(this)
      throw InvalidOperationException("Vulkan window work did not complete during close")
    }
    CloseExternalSessions(
      runtime?.Runtime.DeviceLost == true ? GpuSurfaceStatus.DeviceLost : GpuSurfaceStatus.Closed)
    CaptureDiagnosticValidationBoundary()
    if !workDone {
      if let active = runtime { active.Runtime.MarkTeardownFailed(idleR) }
      else { VulkanSharedRuntime.MarkGlobalTerminalFailure(idleR) }
      RetainTerminalClose(idleR, false, uint64(surface), DiagSwapchainValue(), false)
      return
    }
    let tsDestroyed = TeardownResources(false)
    DestroyCurrentSurface(ignoreError: true)
    if runtime == nil { DestroyUnpublishedNative(false) }
    var flushDiag = runtime == nil
    if let active = runtime {
      var last = false
      vkIgnore(() -> { last = devIdleOk ? active.ReleaseAfterIdle() : active.Release() })
      if !last && active.Runtime.Terminal {
        RetainTerminalClose(active.Runtime.TerminalIdleResult, true, 0uL, 0uL, false)
        return
      }
      runtime = nil
      if last { flushDiag = true }
    }
    if !tsDestroyed { vkIgnore(() -> { timestampState?.AbandonTimestampQueryPool() }) }
    RemoveTextAtlasDiag()
    instance = VkInstance.Null
    device = VkDevice.Null
    CaptureDiagnosticResources()
    memoryAllocator = nil
    UnloadLoader()
    CaptureDiagnosticValidationBoundary()
    RecordDiagnosticEvent(VulkanDiagnosticEventIds.WindowDestroy, VulkanDiagnosticCategories.Window, 0uL, 0, 0uL, 0uL)
    if flushDiag { SealAndFlushDiag() }
    ResetActiveFrameFields()
    if let err = externalCloseError {
      externalCloseError = nil
      ExceptionDispatchInfo.Capture(err).Throw()
    }
  }

  private func UnloadLoader() {
    if !vulkanLoaded { return }
    vkIgnore(() -> { host.UnloadVulkanLibrary() })
    vulkanLoaded = false
  }

  private func TeardownResources(afterLoss bool) bool {
    var tsDestroyed = false
    vkIgnore(ReleaseResizeCover)
    VulkanSharedRuntime.TryDispose(imageScene)
    if !afterLoss {
      VulkanSharedRuntime.TryDispose(offscreenRenderer)
      offscreenRenderer = nil
      vkIgnore(() -> { primitiveRenderer?.ReleaseImageReferences(sceneCompiler.Frame) })
      vkIgnore(() -> { activeFrameSlot?.UploadBatch.Abort() })
      vkIgnore(() -> { AbortUnsubmittedClipMask() })
      CloseDiagnosticFrame(false)
      ClearActiveFrame()
      vkIgnore(() -> { timestampState?.DestroyTimestampQueryPool() })
      vkIgnore(() -> { tsDestroyed = timestampState?.ForceDestroyTimestampQueryPool() ?? false })
      vkIgnore(() -> { primitiveRenderer?.Collect(CompletedGlobalSubmissionSerial()) })
      if let c = colorGlyphAtlas {
        vkIgnore(() -> { c.Collect(uint64.MaxValue) })
        vkIgnore(() -> { c.AbortUploads() })
      }
      if let a = textAtlas {
        vkIgnore(() -> { a.RetireAll(uint64.MaxValue) })
        vkIgnore(() -> { a.Collect(uint64.MaxValue) })
        vkIgnore(() -> { a.AbortUploads() })
      }
      af.ClipMaskStarted = false
      af.ClipMaskPrepared = false
    }
    let resources = frameResources
    primitiveRenderer = nil
    layerPool = nil
    colorGlyphAtlas = nil
    textAtlas = nil
    RebuildFrameResources()
    for res in resources {
      if afterLoss { vkIgnore(() -> { res.DisposeAfterDeviceLoss() }) }
      else { VulkanSharedRuntime.TryDispose(res) }
    }
    textScene = nil
    RemoveTextAtlasDiag()
    imageScene = nil
    if !afterLoss {
      textRedrawPending = false
      imageRedrawPending = false
      imageResources = nil
      if let cur = generation {
        vkIgnore(() -> {
          RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, cur.WaitForPresentCompletion(presentationRetirement))
        })
        VulkanSharedRuntime.TryDispose(cur)
        generation = nil
        CaptureDiagnosticSwapchains()
      }
      DisposeRetiredSwapchains()
      frameSlots.Dispose()
      DestroyCommandPool(false)
      return tsDestroyed
    }
    let staleTs = timestampState
    timestampState = nil
    if let ts = staleTs {
      try { ts.ForceDestroyTimestampQueryPool() } catch (_ Exception) {
        vkIgnore(() -> { ts.AbandonTimestampQueryPool() })
      }
    }
    var swapFail = swapchainPresenter.StartupReleaseFailure
    try {
      let f0 = generation?.DisposeAfterDeviceLoss()
      let f1 = retiredSwapchains.DisposeAfterDeviceLoss()
      swapFail ??= f0 ?? f1
      generation = nil
      CaptureDiagnosticSwapchains()
    } catch (e Exception) { swapFail ??= e.Message }
    nativePresFailure ??= swapFail
    presentationRetirement.ResetAfterDeviceLoss()
    frameSlots.DisposeAfterDeviceLoss()
    DestroyCommandPool(true)
    if swapFail == nil { ReleaseSurfaceAfterLoss(boot.SurfaceCreated, instance, surface) }
    return false
  }

  private func WaitDeviceIdleOrFail() bool -> CheckResult(WaitDeviceIdleResult(), VulkanDiagnosticEventIds.PresentWait)

  private func RecoverLostSurface() bool {
    if !RetireCurrentSwapchain(true) { return false }
    DestroyCurrentSurface()
    if !TryCreateSurface() { return false }
    surfaceLost = false
    return true
  }

  private func RecordFirstSwapchainTiming(t0 uint64) {
    if MarkOnce(1u) && t0 != 0uL { RecordDiagnosticTiming(VulkanDiagnosticEventIds.SwapchainCreate, VulkanDiagnosticCategories.Window, t0) }
  }

  private prop liveResizing bool {
    get -> OperatingSystem.IsWindows() && !host.Transparent && !host.IsPopup
      && WindowsBackdrop.UsesResizeComposition(host.WindowsPresentationHandle)
  }

  private prop liveResizeEnded bool {
    get -> generation?.Composition != nil && !host.Transparent && !liveResizing
  }

  private prop liveResizeSwitching bool {
    get -> liveResizeEnded || (liveResizing && generation != nil && generation?.Composition == nil
      && WindowsBackdrop.PreparesResizeComposition(host.WindowsPresentationHandle))
  }

  // Detaching the visual before the native frame below it is on screen would flash an old frame.
  private func ReleaseResizeCover() {
    resizeCover?.ReleaseReference()
    resizeCover = nil
  }

  // Windows can drop the first native frame presented under the composition, which would leave the
  // new area black. The cover goes after the second frame, and one more frame follows it.
  private func AdvanceResizeCover() {
    if resizeCover == nil { return }
    resizeCoverFrames++
    if resizeCoverFrames >= 2 { ReleaseResizeCover() }
    forceFullRedraw = true
    host.Wake()
  }

  private func TryFastResizeComposition(w int32, h int32) bool {
    if liveResizeEnded || surfaceLost || primitiveRenderer == nil || layerPool == nil
      || generation?.TryResizeComposition(w, h, vsync) != true { return false }
    framebufferWidth = w
    framebufferHeight = h
    requestedWidth = w
    requestedHeight = h
    recreatePending = false
    forceFullRedraw = true
    return true
  }

  private func ReleaseHiddenResources() {
    if runtime?.Runtime.DeviceLost == true {
      hideReleasePending = false
      return
    }
    if readbackRequest?.State == VulkanReadbackState.Pending {
      let r = PollReadback()
      if IsPending(r) { return }
      if r != VkConstants.VK_SUCCESS {
        HandleFrameFailure(r, VulkanDiagnosticEventIds.PresentWait)
        return
      }
    }
    if !WaitForGpu() || !RetireCurrentSwapchain(false) { return }
    PollRetiredSwapchains()
    if retiredSwapchains.Count != 0 { return }
    ClearReadbackPrerequisite()
    primitiveRenderer?.Collect(CompletedGlobalSubmissionSerial())
    primitiveRenderer?.Dispose()
    primitiveRenderer = nil
    layerPool?.Dispose()
    layerPool = nil
    RebuildFrameResources()
    hideReleasePending = false
  }

  private func RecreateSwapchain(w int32, h int32, startup bool = false) bool {
    using let _ = FrameProfileScope(FrameProfileStage.Swapchain)
    if w <= 0 || h <= 0 {
      recreatePending = true
      return true
    }
    if !startup && TryFastResizeComposition(w, h) { return true }
    if !WaitForGpu() { return false }
    generation?.DisposeScrollCache()
    let done = CompletedGlobalSubmissionSerial()
    primitiveRenderer?.Collect(done)
    layerPool?.Collect(done, resizing: true)
    var surfRec = false
    if surfaceLost {
      surfRec = true
      if !RecoverLostSurface() { return false }
    }
    ReleaseResizeCover()
    var next VulkanSwapchainGeneration?
    try {
      if !TryCreateGeneration(w, h, out next) {
        if startup || !surfaceLost { return false }
        surfRec = true
        if !RecoverLostSurface() || !TryCreateGeneration(w, h, out next) { return false }
      }
    } catch (err ExternalException) {
      recreatePending = true
      if err.ErrorCode == int32(VkConstants.VK_ERROR_DEVICE_LOST) {
        HandleFrameFailure(VkConstants.VK_ERROR_DEVICE_LOST, VulkanDiagnosticEventIds.SwapchainCreate)
      } else {
        frameFailureRetryable = true
        surfaceLost = err.ErrorCode == int32(VkConstants.VK_ERROR_SURFACE_LOST_KHR)
        RetireCurrentSwapchain(false)
      }
      return false
    }
    guard let created = next else {
      recreatePending = true
      return true
    }
    let oldFmt = generation != nil ? generation!!.Format : VkFormat(-1)
    nextGenId++
    let old = generation
    if oldFmt != created.Format {
      primitiveRenderer?.Dispose()
      primitiveRenderer = nil
      layerPool?.Dispose()
      layerPool = nil
    }
    RebuildFrameResources()
    generation = created
    IsTransparent = created.IsTransparent
    if let prev = old && created.Composition != nil && !host.Transparent && prev.Composition == nil {
      // WaitForGpu saw every present of the covered swapchain finish, and it presents no more.
      created.Covered = prev
      presentationRetirement.DropGen(prev.Generation)
    } else if let prev = old {
      if !host.Transparent && prev.Composition != nil {
        if created.Composition != nil {
          created.Covered = prev.Covered
          prev.Covered = nil
        } else {
          resizeCover = prev.Composition.Root.Retain()
          resizeCoverFrames = 0
        }
      }
      retiredSwapchains.Enqueue(prev, presentationRetirement)
      CaptureDiagnosticSwapchains()
      if !prev.PresentFenceEnabled {
        if !WaitDeviceIdleOrFail() { return false }
        DisposeRetiredSwapchains()
      }
    } else { CaptureDiagnosticSwapchains() }
    created.ResetSceneVersions()
    let rt = vkReq(runtime, "Vulkan shared runtime is unavailable").Runtime
    primitiveRenderer ??= VulkanPrimitiveRenderer(
      device, dispatch, created.Format, 64, imageResources, rt.Generation,
      rt.MaxStorageBufferRange, rt.PrimitiveState, 2, textAtlas,
      windowObjectAccounting, memoryAllocator, memoryOwnerId)
    if layerPool == nil {
      let alloc = vkReq(memoryAllocator, "Vulkan layer pool resources are unavailable")
      let imgs = vkReq(imageResources, "Vulkan layer pool resources are unavailable")
      layerPool = VulkanOffscreenLayerPool(
        device, dispatch, alloc, imgs.DescriptorSetLayout,
        rt.PrimitiveState.BackdropMipSampledDescriptorSetLayout,
        rt.PrimitiveState.BackdropMipStorageDescriptorSetLayout,
        created.Format, windowObjectAccounting, rt.ResourcePolicy.OffscreenLayerInitialCapacity,
        rt.Facts.MaxImageDimension2D, diagnostics, memoryOwnerId)
    }
    primitiveRenderer!!.SetLayerPool(layerPool)
    RebuildFrameResources()
    if MarkOnce(2u) { RecordDiagnosticTiming(VulkanDiagnosticEventIds.PerWindowRenderer, VulkanDiagnosticCategories.Window, startupRendStart) }
    requestedWidth = w
    requestedHeight = h
    recreatePending = false
    forceFullRedraw = true
    if surfRec { diagnostics?.AddCounter(VulkanCounterId.SurfaceRecoveryCount) }
    return true
  }

  private func CheckPresentWait(r VkResult) bool {
    if IsPending(r) {
      RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, r)
      frameFailureRetryable = true
      return false
    }
    return CheckResult(r, VulkanDiagnosticEventIds.PresentWait)
  }

  private func RetireCurrentSwapchain(destroySurface bool) bool {
    if let old = generation {
      if runtime?.Runtime.QueueWorker.HasOutstandingWork == true {
        frameFailureRetryable = true
        host.Wake()
        return false
      }
      if !old.PresentFenceEnabled && !WaitDeviceIdleOrFail() { return false }
      if old.PresentFenceEnabled && destroySurface {
        if !CheckPresentWait(old.PollForPresentCompletion(presentationRetirement)) { return false }
        if OperatingSystem.IsMacOS() && !WaitDeviceIdleOrFail() { return false }
        old.Dispose()
      } else { retiredSwapchains.Enqueue(old, presentationRetirement) }
      generation = nil
      CaptureDiagnosticSwapchains()
      if !old.PresentFenceEnabled { DisposeRetiredSwapchains() }
    }
    if destroySurface { DestroyCurrentSurface() }
    return true
  }

  private func DestroyCurrentSurface(ignoreError bool = false) {
    if boot.SurfaceCreated && instance != VkInstance.Null {
      vkTry(ignoreError, () -> { host.DestroyVulkanSurface(instance.Raw, surface.Raw) })
      windowObjectAccounting?.Release()
    }
    surface = VkSurfaceKHR.Null
    boot.SurfaceCreated = false
  }

  private func CollectRetiredSwapchains() {
    let n = retiredSwapchains.Count
    if n == 0 { return }
    if OperatingSystem.IsMacOS() && presentationRetirement.HasReadyRetiredGeneration()
      && !WaitDeviceIdleOrFail() { return }
    retiredSwapchains.CollectReady(presentationRetirement)
    if retiredSwapchains.Count != n { CaptureDiagnosticSwapchains() }
  }

  private func PollRetiredSwapchains() {
    var i = 0
    while i < retiredSwapchains.Count {
      let r = retiredSwapchains.Generation(i).PollForPresentCompletion(presentationRetirement)
      if r == VkConstants.VK_SUCCESS {
        if OperatingSystem.IsMacOS() && !WaitDeviceIdleOrFail() { return }
        retiredSwapchains.CollectCompleted(i, presentationRetirement)
        CaptureDiagnosticSwapchains()
      } else if IsPending(r) { i++ }
      else {
        HandleFrameFailure(r, VulkanDiagnosticEventIds.PresentWait)
        return
      }
    }
  }

  private func DisposeRetiredSwapchains() {
    var r = VkConstants.VK_SUCCESS
    while retiredSwapchains.TryWaitAndDisposeNext(presentationRetirement, out r) {
      CaptureDiagnosticSwapchains()
      if r != VkConstants.VK_SUCCESS { RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, r) }
    }
  }

  private func CheckOwnedWork(wait bool, out ready bool) VkResult {
    ready = true
    if wait {
      if frameBegun { return VkConstants.VK_ERROR_INITIALIZATION_FAILED }
      if runtime?.Runtime.QueueWorker.HasOutstandingWork == true { return VkConstants.VK_NOT_READY }
    }
    for i in 0 ... 2 {
      let idx = uint32(i)
      if let slot = frameSlots.Slot(idx) {
        let r = wait ? slot.WaitForCompletion() : slot.PollForCompletion()
        RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, r)
        if r == VkConstants.VK_SUCCESS {
          presentationRetirement.CollectCompleted(idx, slot.LastCompletedSerial)
        } else if wait { return r }
        else if r == VkConstants.VK_ERROR_DEVICE_LOST { runtime?.Runtime.MarkDeviceLost() }
        else { ready = false }
      }
    }
    for j in 0 ... (retiredSwapchains.Count + (generation != nil ? 1 : 0)) {
      let gen = j < retiredSwapchains.Count ? retiredSwapchains.Generation(j) : generation!!
      if wait && !gen.PresentFenceEnabled { return VkConstants.VK_ERROR_FEATURE_NOT_PRESENT }
      let r = wait ? gen.WaitForPresentCompletion(presentationRetirement)
        : gen.PollForPresentCompletion(presentationRetirement)
      RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, r)
      if r != VkConstants.VK_SUCCESS {
        if wait { return r }
        if r == VkConstants.VK_ERROR_DEVICE_LOST { runtime?.Runtime.MarkDeviceLost() }
        else { ready = false }
      }
    }
    return VkConstants.VK_SUCCESS
  }

  private func PollAllPendingForClose() bool {
    let _ = CheckOwnedWork(false, out var ready)
    return ready
  }

  private func WaitForOwnedWorkCompletion() VkResult -> CheckOwnedWork(true, out var _)

  private func TryCreateGeneration(w int32, h int32, out next VulkanSwapchainGeneration?) bool {
    next = nil
    if nextGenId == uint64.MaxValue { throw OverflowException("Vulkan swapchain gen overflow") }
    let spec = VulkanSwapchainCreateSpec{
      Device: device, Dispatch: dispatch, InstanceDispatch: instanceDispatch,
      PhysicalDevice: physicalDevice, Surface: surface,
      GraphicsFamilyIndex: queueFamilyIndex, PresentFamilyIndex: presentFamilyIndex,
      SwapchainMutableFormat: deviceFacts.SwapchainMutableFormat,
      SwapchainMaintenanceVariant: boot.SwapMaint, WindowObjectAccounting: windowObjectAccounting,
      Diagnostics: diagnostics, Runtime: runtime?.Runtime,
      OldSwapchain: generation?.Covered?.Handle ?? generation?.Handle ?? VkSwapchainKHR.Null,
      PreviousComposition: generation?.Composition, GenerationId: nextGenId,
      Width: w, Height: h, Vsync: vsync, Transparent: host.Transparent,
      LiveResize: liveResizing,
      AllowInherited: host.AllowInheritedCompositeAlpha,
      PreferExtent: host.PreferRequestedFramebufferExtent,
      PreferMinimumImageCount: host.PreferMinimumSwapchainImageCount,
      IsPopup: host.IsPopup, Hwnd: host.WindowsPresentationHandle,
      OnFirstSwapchain: RecordFirstSwapchainTiming,
    }
    let ok = swapchainPresenter.TryCreateGeneration(
      spec, host, ref startupState, out next, out let lost, out let retry)
    if lost { surfaceLost = true }
    if spec.LiveResize && ok && next?.Composition == nil {
      WindowsBackdrop.SetResizeComposition(spec.Hwnd, false)
    }
    if retry { frameFailureRetryable = true }
    return ok
  }

  internal func DrainStartup(afterDeviceLoss bool = false) bool ->
    swapchainPresenter.DrainStartup(host, afterDeviceLoss)
  private func QuerySurfaceCapabilities() VkSurfaceCapabilitiesKHR? ->
    VulkanSwapchainPresenter.QuerySurfaceCapabilities(instanceDispatch, physicalDevice, surface)
  private func SelectEncodedFormat(
    formats *VkSurfaceFormatKHR, count uint32, out selected VkSurfaceFormatKHR) bool ->
    VulkanSwapchainPresenter.SelectEncodedFormat(
      formats, count, deviceFacts.SwapchainMutableFormat, out selected)

  private func WaitForGpu() bool {
    if runtime?.Runtime.QueueWorker.HasOutstandingWork == true {
      frameFailureRetryable = true
      host.Wake()
      return false
    }
    var prepped = 0
    for i in 0 ... 2 {
      let idx = uint32(i)
      if let slot = frameSlots.Slot(idx) {
        if !CheckPresentWait(slot.PrepareAcquire()) {
          for j in 0 ... prepped { frameSlots.Slot(uint32(j))?.AbortPrepared() }
          return false
        }
        prepped = i + 1
        presentationRetirement.CollectCompleted(idx, slot.LastCompletedSerial)
      }
    }
    for j in 0 ... prepped { frameSlots.Slot(uint32(j))?.AbortPrepared() }
    if let cur = generation && cur.PresentFenceEnabled {
      let r = cur.PollForPresentCompletion(presentationRetirement)
      if r == VkConstants.VK_ERROR_SURFACE_LOST_KHR {
        RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, r)
        surfaceLost = true
        return true
      }
      if !CheckPresentWait(r) { return false }
    }
    return true
  }

  private func WaitDeviceIdleResult() VkResult {
    if let active = runtime { return active.Runtime.WaitDeviceIdleResult() }
    let fn = device != VkDevice.Null && boot.WaitIdleAddr != nint(0)
      ? (boot.WaitIdleAddr as (unmanaged[Cdecl](VkDevice) -> VkResult)?) : nil
    if fn == nil { return VkConstants.VK_ERROR_INITIALIZATION_FAILED }
    using let _ = FrameProfileScope(FrameProfileStage.DeviceIdle)
    return fn(device)
  }

  private func CompletedGlobalSubmissionSerial() uint64 {
    guard let active = runtime else { return 0uL }
    let r = active.Runtime.GetCompletedGraphicsSubmissionSerial(out var done)
    RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, r)
    if r != VkConstants.VK_SUCCESS {
      if r == VkConstants.VK_ERROR_DEVICE_LOST { active.Runtime.MarkDeviceLost() }
      throw InvalidOperationException("Vulkan graphics timeline query failed: $r")
    }
    return done
  }

  private func ResetActiveFrameFields() {
    preAcquireReady = false
    frameBegun = false
    frameRenderDeferred = false
    initialImageUploadFrame = false
    frameFailureRetryable = false
    activeFrameSlot = nil
    activeFrameSlotIndex = 0u
    pendingGlobalSubmissionSerial = 0uL
    af = WindowActiveFrameMeta{}
  }

  private func ClearActiveFrame() {
    ResetActiveFrameFields()
    frameSlots.Advance()
  }

  private func FinishAbortedFrame() {
    CloseDiagnosticFrame(false)
    ClearActiveFrame()
  }

  private func AbortPendingFrameWork() {
    vkIgnore(() -> { AbortUnsubmittedTextUpload() })
    vkIgnore(() -> { activeFrameSlot?.UploadBatch.Abort() })
    vkIgnore(() -> { AbortUnsubmittedClipMask() })
    layerPool?.Abort()
    generation?.ScrollCache?.AbandonRecorded()
  }

  private func CancelDeferredInitialFrame() {
    if !frameBegun || queueStage != QueueStageIdle || !frameRenderDeferred { return }
    AbortUnsubmittedTextUpload()
    vkIgnore(() -> { activeFrameSlot?.UploadBatch.Abort() })
    if !RuntimeBad() { AbandonRecordedFrameForRetry() }
    FinishAbortedFrame()
  }

  private func AbortUnsubmittedTextUpload() {
    colorGlyphAtlas?.AbortUploads()
    if let atlas = textAtlas
      && atlas.AbortUploads(activeFrameSlot?.CommandBuffer ?? VkCommandBuffer.Null) {
      textScene?.RestoreUpload()
    }
  }

  private func AbortUnsubmittedClipMask() {
    if !af.ClipMaskStarted { return }
    vkIgnore(() -> { primitiveRenderer?.Abort(int32(activeFrameSlotIndex)) })
    af.ClipMaskStarted = false
    af.ClipMaskPrepared = false
  }

  private func TryAbandonRecordedFrameForRetry() VkResult {
    guard let slot = activeFrameSlot else { return VkConstants.VK_ERROR_INITIALIZATION_FAILED }
    let r = slot.AbandonAcquiredForSwapchainRetirement()
    if r == VkConstants.VK_SUCCESS {
      recreatePending = true
      forceFullRedraw = true
      frameFailed = false
    }
    return r
  }

  private func AbandonRecordedFrameForRetry() {
    let r = TryAbandonRecordedFrameForRetry()
    RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, r)
    if r == VkConstants.VK_SUCCESS { return }
    if r != VkConstants.VK_ERROR_DEVICE_LOST { runtime?.Runtime.MarkTeardownFailed(r) }
    HandleFrameFailure(r, VulkanDiagnosticEventIds.PresentWait)
    throw InvalidOperationException("Vulkan acquired frame could not be retired: $r")
  }

  private func HandleFrameFailure(r VkResult, eventId uint64) {
    if r == VkConstants.VK_ERROR_OUT_OF_DATE_KHR || r == VkConstants.VK_SUBOPTIMAL_KHR
      || r == VkConstants.VK_ERROR_SURFACE_LOST_KHR {
      frameFailureRetryable = true
      recreatePending = true
      if r == VkConstants.VK_ERROR_SURFACE_LOST_KHR { surfaceLost = true }
      return
    }
    frameFailureRetryable = false
    if r == VkConstants.VK_ERROR_DEVICE_LOST {
      runtime?.Runtime.MarkDeviceLost()
      recoveryPending = true
      forceFullRedraw = true
      return
    }
    CaptureDiagnosticFatal(int32(r), eventId)
    throw InvalidOperationException("Vulkan frame operation failed: $r")
  }

  private func ResolveScale(v float32) float32 ->
    Single.IsNaN(v) || Single.IsInfinity(v) || v <= 0.0F ? 1.0F : v
}
