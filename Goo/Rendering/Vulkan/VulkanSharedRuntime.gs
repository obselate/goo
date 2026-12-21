package Goo

import System
import System.Collections.Generic
import System.Diagnostics
import System.Threading

internal data struct VulkanSharedDeviceFacts {
  var ApiVersion uint32
  var DriverVersion uint32
  var VendorId uint32
  var DeviceId uint32
  var DeviceType int32
  var MaxImageDimension2D uint32
  var DeviceName string?
  var TimestampValidBits uint32
  var TimestampPeriod float32
  var TimestampComputeAndGraphics VkBool32
  var SwapchainMutableFormat bool
  var IncrementalPresent bool

  internal func ToRenderingDeviceInfo() RenderingDeviceInfo {
    let kind = switch DeviceType {
      case VkConstants.VK_PHYSICAL_DEVICE_TYPE_INTEGRATED_GPU: RenderingDeviceKind.IntegratedGpu
      case VkConstants.VK_PHYSICAL_DEVICE_TYPE_DISCRETE_GPU: RenderingDeviceKind.DiscreteGpu
      case VkConstants.VK_PHYSICAL_DEVICE_TYPE_VIRTUAL_GPU: RenderingDeviceKind.VirtualGpu
      case VkConstants.VK_PHYSICAL_DEVICE_TYPE_CPU: RenderingDeviceKind.Cpu
      default: RenderingDeviceKind.Other
    }
    return RenderingDeviceInfo{ Kind: kind, Name: DeviceName ?? "" }
  }
}

internal unsafe struct VulkanSharedRuntimeInit {
  internal var Instance VkInstance
  internal var InstanceDispatch VkInstanceDispatch
  internal var PhysicalDevice VkPhysicalDevice
  internal var Device VkDevice
  internal var Dispatch VkDeviceDispatch
  internal var GraphicsQueue VkQueue
  internal var PresentQueue VkQueue
  internal var GraphicsFamilyIndex uint32
  internal var PresentFamilyIndex uint32
  internal var DeviceWaitIdleAddress nint
  internal var InstanceMaintenanceVariant VulkanSwapchainMaintenanceVariant
  internal var SwapchainMaintenanceVariant VulkanSwapchainMaintenanceVariant
  internal var Facts VulkanSharedDeviceFacts
  internal var MemoryBudgetAvailable bool
  internal var Diagnostics VulkanDiagnostics?
  internal var DebugUtilsEnabled bool
  internal var Validation VulkanDiagnosticsValidation?
  internal var ValidationMessenger VkDebugUtilsMessengerEXT
  internal var ValidationMessengerCreated bool
  internal var InstanceDestroyAvailable bool
  internal var DeviceDestroyAvailable bool
  internal var ObjectAccounting VulkanObjectAccounting?
  internal var SharedObjectAccounting VulkanObjectAccounting?
  internal var Host VulkanSurfaceHost
  internal var EnabledInstanceExtensions ([]string)?
  internal var SurfacePresentationReady bool
}

private func recordRuntimeStage(diag VulkanDiagnostics?, t0 uint64, id uint32, cat uint32) {
  if t0 != 0uL {
    diag?.RecordStage(0uL, 0uL, 0uL, 0uL, 0uL, 0uL, 0uL, 0uL, 0uL,
      id, cat, t0, uint64(Stopwatch.GetTimestamp()))
  }
}

internal unsafe sealed class VulkanSharedRuntime : IDisposable {
  internal let Instance VkInstance
  internal let InstanceDispatch VkInstanceDispatch
  internal let PhysicalDevice VkPhysicalDevice
  internal let Device VkDevice
  internal let Dispatch VkDeviceDispatch
  internal let GraphicsQueue VkQueue
  internal let PresentQueue VkQueue
  internal let GraphicsTimeline VkSemaphore
  internal let QueueWorker VulkanQueueWorker
  internal let GraphicsFamilyIndex uint32
  internal let PresentFamilyIndex uint32
  internal let DeviceWaitIdleAddress nint
  internal let InstanceMaintenanceVariant VulkanSwapchainMaintenanceVariant
  internal let SwapchainMaintenanceVariant VulkanSwapchainMaintenanceVariant
  internal let Facts VulkanSharedDeviceFacts
  internal let MaxStorageBufferRange VkDeviceSize
  internal let ResourcePolicy VulkanResourcePolicy
  internal let MemoryAllocator VulkanMemoryAllocator
  internal let ImageResources VulkanImageResources
  internal let PipelineCache VulkanPipelineCache
  internal let PrimitiveState VulkanSharedPrimitiveState
  internal let ImageIdentityRegistry VulkanImageIdentityRegistry
  internal let ObjectAccounting VulkanObjectAccounting?
  internal let Diagnostics VulkanDiagnostics?
  internal let DebugUtilsEnabled bool
  internal let Generation uint64

  private let sharedAcc VulkanObjectAccounting?
  private let validation VulkanDiagnosticsValidation?
  private let messenger VkDebugUtilsMessengerEXT
  private let messengerCreated bool
  private let canDestroyInst bool
  private let canDestroyDev bool
  private let instExts []string
  private let canPresent bool
  private let releaseLoader Action
  private let processExit EventHandler
  private var lastTracedSerial uint64
  private var maxMacIdleSerial uint64
  private var refs int32 = 1
  private var deviceLost bool
  private var terminal bool
  private var termResult VkResult = VkConstants.VK_SUCCESS
  private var disposed bool
  private var published bool

  internal prop DeviceLost bool { get -> deviceLost }
  internal prop Disposed bool { get -> disposed }
  internal prop Terminal bool { get -> terminal }
  internal prop TerminalIdleResult VkResult { get -> termResult }

  shared {
    private var current VulkanSharedRuntime?
    private var genSeed uint64
    private var retainedRegistry VulkanImageIdentityRegistry?
    private var termFail bool
    private var termFailResult VkResult = VkConstants.VK_SUCCESS
    private var failNextSubmit int32

    internal func TryDispose(item IDisposable?) {
      if let t = item { vkIgnore(() -> { t.Dispose() }) }
    }

    internal func FailNextGraphicsSubmissionForTest() { Interlocked.Exchange(ref failNextSubmit, 1) }
    internal func TakeTestGraphicsSubmissionFailure() bool ->
      Interlocked.Exchange(ref failNextSubmit, 0) != 0
    internal func DrainTestGraphicsSubmissionFailure() VkResult ->
      current?.WaitDeviceIdleResult() ?? VkConstants.VK_ERROR_INITIALIZATION_FAILED
    internal func EnsureMacCommandBuffersRetired(dev VkDevice, serial uint64) {
      if !OperatingSystem.IsMacOS() || serial == 0uL || dev == VkDevice.Null { return }
      if let owner = current && owner.Device == dev { owner.EnsureMacCommandBuffersRetired(serial) }
    }
    internal func HoldQueueSubmitForMailboxForTest(m VulkanQueueMailbox) ->
      VulkanQueueWorker.HoldSubmitForMailboxForTest(m)
    internal func HoldQueuePresentForMailboxForTest(m VulkanQueueMailbox) ->
      VulkanQueueWorker.HoldPresentForMailboxForTest(m)
    internal func ReleaseHeldQueueCallForTest() -> VulkanQueueWorker.ReleaseHeldQueueCallForTest()
    internal func WaitForHeldQueueCallForTest(ms int32) bool ->
      VulkanQueueWorker.WaitForHeldQueueCallForTest(ms)
    internal func DeferNextQueueEnqueueForTest() -> VulkanQueueWorker.DeferNextEnqueueForTest()
    internal prop QueueEnqueueDeferralCountForTest int64 {
      get -> VulkanQueueWorker.EnqueueDeferralCountForTest
    }
    internal prop HasPublishedRuntime bool { get -> current != nil }

    internal func PersistPipelineCache() {
      if let owner = Volatile.Read(in current) && !owner.disposed && !owner.deviceLost {
        owner.PipelineCache.Persist()
      }
    }

    internal func TryAcquire() VulkanSharedLease? {
      if current?.DeviceLost == true {
        if let f = VulkanDeviceRecoveryCoordinator.Recover(VkConstants.VK_ERROR_DEVICE_LOST) { throw f.Error }
      }
      if let owner = current {
        owner.EnsureActive()
        return owner.AcquireLease()
      }
      vkCheck(!termFail,
        "Vulkan shared runtime is terminal after idle failure: ${int32(termFailResult)}")
      return nil
    }

    internal func Create(ref spec VulkanSharedRuntimeInit) VulkanSharedLease {
      vkCheck(current == nil, "Vulkan shared runtime already published")
      vkCheck(!termFail,
        "Vulkan shared runtime is terminal after idle failure: ${int32(termFailResult)}")
      if genSeed == uint64.MaxValue { throw OverflowException("Vulkan runtime generation overflow") }
      var phys = VkPhysicalDeviceProperties{}
      var mem = VkPhysicalDeviceMemoryProperties{}
      spec.InstanceDispatch.vkGetPhysicalDeviceProperties(spec.PhysicalDevice, &phys)
      spec.InstanceDispatch.vkGetPhysicalDeviceMemoryProperties(spec.PhysicalDevice, &mem)
      let maxStor = phys.limits.maxStorageBufferRange
      vkRng(maxStor != 0u, "maxStorageBufferRange")
      genSeed++
      var alloc VulkanMemoryAllocator?
      var imgs VulkanImageResources?
      var cache VulkanPipelineCache?
      var prims VulkanSharedPrimitiveState?
      var reg VulkanImageIdentityRegistry?
      var newReg = false
      var dropLoader Action?
      let t0 = spec.Diagnostics == nil ? 0uL : uint64(Stopwatch.GetTimestamp())
      try {
        let bgt = VulkanMemoryBudgetState(
          spec.PhysicalDevice, spec.InstanceDispatch, mem.memoryHeapCount, spec.MemoryBudgetAvailable)
        alloc = VulkanMemoryAllocator(spec.Device, spec.Dispatch, mem,
          phys.limits.maxMemoryAllocationCount, phys.limits.nonCoherentAtomSize,
          phys.limits.bufferImageGranularity, bgt, spec.SharedObjectAccounting)
        alloc.ProfileGeneration = genSeed
        alloc.RefreshBudget()
        let pol = VulkanResourcePolicy()
        imgs = VulkanImageResources(spec.Device, spec.Dispatch, alloc, pol.ImageInitialResourceCapacity,
          pol.ImageInitialLogicalCapacity, pol.ImageStagingInitialBytes, pol.ImageStagingHardBytes,
          pol.ImageUploadInitialRangeCapacity, spec.Diagnostics, genSeed, spec.SharedObjectAccounting)
        let ct0 = spec.Diagnostics == nil ? 0uL : uint64(Stopwatch.GetTimestamp())
        cache = VulkanPipelineCache(spec.Device, spec.Dispatch, spec.Facts.VendorId,
          spec.Facts.DeviceId, spec.Facts.DriverVersion, &phys.pipelineCacheUUID[0],
          spec.SharedObjectAccounting)
        recordRuntimeStage(spec.Diagnostics, ct0, VulkanDiagnosticEventIds.PipelineCacheLoad, VulkanDiagnosticCategories.Pipeline)
        prims = VulkanSharedPrimitiveState(
          spec.Device, spec.Dispatch, cache, imgs!!, genSeed, spec.SharedObjectAccounting)
        reg = retainedRegistry ?? VulkanImageIdentityRegistry(pol.ImageIdentityInitialCapacity)
        if retainedRegistry == nil {
          retainedRegistry = reg
          newReg = true
        }
        dropLoader = spec.Host.RetainVulkanLibrary()
        let owner = VulkanSharedRuntime(
          ref spec, maxStor, pol, alloc!!, imgs!!, cache, prims, reg, genSeed, dropLoader)
        recordRuntimeStage(spec.Diagnostics, t0, VulkanDiagnosticEventIds.SharedResources, VulkanDiagnosticCategories.Runtime)
        return VulkanSharedLease(owner)
      } catch (_ Exception) {
        if newReg {
          TryDispose(reg)
          retainedRegistry = nil
        }
        TryDispose(prims)
        TryDispose(cache)
        TryDispose(imgs)
        TryDispose(alloc)
        dropLoader?.Invoke()
        rethrow
      }
    }

    internal func MarkGlobalTerminalFailure(r VkResult) {
      termFail = true
      termFailResult = r
      if current == nil { DisposeRetainedRegistry() }
    }

    internal func ClearTerminalFailureForTest() {
      termFail = false
      termFailResult = VkConstants.VK_SUCCESS
      Interlocked.Exchange(ref failNextSubmit, 0)
    }

    private func DisposeRetainedRegistry() {
      let kept = retainedRegistry
      retainedRegistry = nil
      TryDispose(kept)
    }

    internal func QuiescePublishedQueueAfterDeviceLoss() {
      current?.MarkDeviceLost()
      current?.QuiesceQueueAfterDeviceLoss()
    }

    internal func DiscardAfterDeviceLoss() {
      current?.DisposeAfterDeviceLoss()
      current = nil
    }
  }

  private init(
    ref spec VulkanSharedRuntimeInit, maxStor uint32, pol VulkanResourcePolicy,
    alloc VulkanMemoryAllocator, imgs VulkanImageResources, cache VulkanPipelineCache,
    prims VulkanSharedPrimitiveState, reg VulkanImageIdentityRegistry,
    gen uint64, releaseLoader Action) {
    if spec.Instance == VkInstance.Null || spec.PhysicalDevice == VkPhysicalDevice.Null
      || spec.Device == VkDevice.Null || spec.GraphicsQueue == VkQueue.Null {
      throw ArgumentException("Vulkan shared runtime handles cannot be null")
    }
    if spec.ObjectAccounting == nil && spec.SharedObjectAccounting != nil {
      throw ArgumentException("Vulkan shared object accounting parent is unavailable")
    }
    let hasPres = spec.PresentQueue != VkQueue.Null
    let pQueue = hasPres ? spec.PresentQueue : spec.GraphicsQueue
    Instance = spec.Instance
    InstanceDispatch = spec.InstanceDispatch
    PhysicalDevice = spec.PhysicalDevice
    Device = spec.Device
    Dispatch = spec.Dispatch
    GraphicsQueue = spec.GraphicsQueue
    PresentQueue = pQueue
    GraphicsTimeline = VulkanSynchronizationFactory.CreateTimelineSemaphore(
      spec.Device, spec.Dispatch, spec.SharedObjectAccounting)
    QueueWorker = VulkanQueueWorker(spec.GraphicsQueue, spec.Dispatch, GraphicsTimeline, pQueue)
    GraphicsFamilyIndex = spec.GraphicsFamilyIndex
    PresentFamilyIndex = hasPres ? spec.PresentFamilyIndex : spec.GraphicsFamilyIndex
    DeviceWaitIdleAddress = spec.DeviceWaitIdleAddress
    InstanceMaintenanceVariant = spec.InstanceMaintenanceVariant
    SwapchainMaintenanceVariant = spec.SwapchainMaintenanceVariant
    Facts = spec.Facts
    MaxStorageBufferRange = VkDeviceSize(maxStor)
    ResourcePolicy = pol
    MemoryAllocator = alloc
    ImageResources = imgs
    PipelineCache = cache
    PrimitiveState = prims
    ImageIdentityRegistry = reg
    ObjectAccounting = spec.ObjectAccounting
    sharedAcc = spec.SharedObjectAccounting
    Diagnostics = spec.Diagnostics
    DebugUtilsEnabled = spec.DebugUtilsEnabled
    validation = spec.Validation
    messenger = spec.ValidationMessenger
    messengerCreated = spec.ValidationMessengerCreated
    canDestroyInst = spec.InstanceDestroyAvailable
    canDestroyDev = spec.DeviceDestroyAvailable
    instExts = spec.EnabledInstanceExtensions ?? Array.Empty[string]()
    canPresent = spec.SurfacePresentationReady
    this.releaseLoader = releaseLoader
    Generation = gen
    processExit = (_, _) -> {
      PrimitiveState.StopPipelinePreparation()
      if !QueueWorker.Stop(presentTimeoutMs: 5000) {
        let sub = QueueWorker.LastSubmittedGraphicsSubmissionSerial
        if sub != 0uL { WaitGraphicsSubmission(sub, UInt64.MaxValue) }
        return
      }
      if WaitDeviceIdleResult() == VkConstants.VK_SUCCESS { PipelineCache.Persist() }
    }
    AppDomain.CurrentDomain.ProcessExit += processExit
  }

  private func EnsureActive() {
    ObjectDisposedException.ThrowIf(disposed, "VulkanSharedRuntime")
    vkCheck(!deviceLost, "Vulkan shared runtime device is lost")
    vkCheck(!terminal, "Vulkan shared runtime is terminal")
  }

  private func Unavailable() VkResult ->
    if disposed { VkConstants.VK_ERROR_INITIALIZATION_FAILED }
    else if deviceLost { VkConstants.VK_ERROR_DEVICE_LOST }
    else if terminal { termResult }
    else { VkConstants.VK_SUCCESS }

  internal func SupportsPresentation(requiredExts []string) bool {
    if !canPresent { return false }
    for ext in requiredExts {
      if ext != VkConstants.VK_KHR_PORTABILITY_ENUMERATION_EXTENSION_NAME
        && Array.IndexOf(instExts, ext) < 0 { return false }
    }
    return true
  }

  internal func Publish() {
    vkCheck(current == nil && !disposed && !published, "Vulkan shared runtime cannot be published")
    published = true
    current = this
  }

  internal func EnqueueGraphicsSubmission(mailbox VulkanQueueMailbox, validate Action[uint64]) bool {
    vkNotNull(!Object.ReferenceEquals(validate, nil), "validate")
    EnsureActive()
    return QueueWorker.EnqueueSubmit(mailbox, validate)
  }

  internal func DrainAcquiredSemaphore(sem VkSemaphore) VkResult {
    if sem == VkSemaphore.Null { throw ArgumentException("semaphore") }
    let bad = Unavailable()
    if bad != VkConstants.VK_SUCCESS { return bad }
    let mb = QueueWorker.CreateMailbox(nil)
    mb.PrepareSubmit(VkCommandBuffer.Null, sem, VkSemaphore.Null)
    vkCheck(mb.BeginSubmit(), "Vulkan acquire drain mailbox busy")
    var serial uint64
    while !QueueWorker.EnqueueSubmit(mb, (v uint64) -> { serial = v }) {
      let st = Unavailable()
      if st != VkConstants.VK_SUCCESS {
        mb.CancelSubmit()
        return st
      }
      Thread.Yield()
    }
    var sub VkResult
    while !mb.TakeSubmitCompletion(out sub) { Thread.Yield() }
    mb.ResetSubmitCompletion()
    if sub == VkConstants.VK_ERROR_DEVICE_LOST { MarkDeviceLost() }
    return sub != VkConstants.VK_SUCCESS ? sub : WaitGraphicsSubmission(serial, VkConstants.VK_WHOLE_SIZE)
  }

  internal func GetCompletedGraphicsSubmissionSerial(out value uint64) VkResult {
    value = 0uL
    let bad = Unavailable()
    if bad != VkConstants.VK_SUCCESS { return bad }
    let r = Dispatch.vkGetSemaphoreCounterValue(Device, GraphicsTimeline, &value)
    if r == VkConstants.VK_ERROR_DEVICE_LOST { MarkDeviceLost() }
    if let rec = FrameRecorder.Current && r == VkConstants.VK_SUCCESS && value > lastTracedSerial {
      lastTracedSerial = value
      rec.Instant(VulkanDiagnosticEventIds.Submit, VulkanDiagnosticCategories.Timing,
        FrameTraceContext{ SubmissionId: value, DeviceId: uint64(Device), DeviceGeneration: Generation },
        source: "graphics.completion-observed")
    }
    return r
  }

  internal func PollGraphicsSubmission(serial uint64) VkResult {
    vkRng(serial != 0uL, "serial")
    let r = GetCompletedGraphicsSubmissionSerial(out var done)
    return r != VkConstants.VK_SUCCESS ? r : (done >= serial ? VkConstants.VK_SUCCESS : VkConstants.VK_NOT_READY)
  }

  internal func WaitGraphicsSubmission(serial uint64, timeout uint64) VkResult {
    vkRng(serial != 0uL, "serial")
    let bad = Unavailable()
    if bad != VkConstants.VK_SUCCESS { return bad }
    let r = vkWaitSem(Device, Dispatch, GraphicsTimeline, serial, timeout)
    if r == VkConstants.VK_ERROR_DEVICE_LOST { MarkDeviceLost() }
    return r
  }

  private func AcquireLease() VulkanSharedLease {
    EnsureActive()
    if refs == Int32.MaxValue { throw OverflowException("Vulkan runtime ref count overflow") }
    refs++
    return VulkanSharedLease(this)
  }

  private func DecLease(dispose bool, idle bool) bool {
    if disposed { return false }
    vkCheck(refs > 0, "Vulkan runtime lease count is invalid")
    refs--
    if !dispose || refs != 0 { return false }
    DisposeCore(false, idle)
    return disposed
  }

  internal func ReleaseLease() bool -> DecLease(true, false)
  internal func ReleaseLeaseAfterIdle() bool -> DecLease(true, true)
  internal func AbandonLeaseAfterDeviceLoss() { let _ = DecLease(false, true) }

  internal func MarkDeviceLost() {
    if disposed { return }
    deviceLost = true
    QueueWorker.MarkFaulted()
  }

  internal func QuiesceQueueAfterDeviceLoss() -> QueueWorker.QuiesceAfterDeviceLoss()

  internal func MarkTeardownFailed(r VkResult) {
    if disposed { return }
    terminal = true
    termResult = r
    termFail = true
    termFailResult = r
    QueueWorker.MarkFaulted()
    DisposeRetainedRegistry()
    if r == VkConstants.VK_ERROR_DEVICE_LOST { deviceLost = true }
  }

  internal func WaitDeviceIdleResult() VkResult {
    let bad = Unavailable()
    if bad != VkConstants.VK_SUCCESS { return bad }
    let waitFn = Device != VkDevice.Null && DeviceWaitIdleAddress != nint(0)
      ? (DeviceWaitIdleAddress as (unmanaged[Cdecl](VkDevice) -> VkResult)?) : nil
    if waitFn == nil { return VkConstants.VK_ERROR_INITIALIZATION_FAILED }
    let sub = QueueWorker.LastSubmittedGraphicsSubmissionSerial
    var r VkResult
    {
      using let _ = FrameProfileScope(FrameProfileStage.DeviceIdle)
      let (g, p) = (QueueWorker.GraphicsQueueGate, QueueWorker.PresentQueueGate)
      if Object.ReferenceEquals(g, p) { lock g { r = waitFn(Device) } }
      else { lock g { lock p { r = waitFn(Device) } } }
    }
    if r == VkConstants.VK_SUCCESS && sub > maxMacIdleSerial { maxMacIdleSerial = sub }
    if r == VkConstants.VK_ERROR_DEVICE_LOST { MarkDeviceLost() }
    return r
  }

  internal func EnsureMacCommandBuffersRetired(serial uint64) {
    if !OperatingSystem.IsMacOS() || serial == 0uL || serial <= maxMacIdleSerial
      || Unavailable() != VkConstants.VK_SUCCESS { return }
    if WaitDeviceIdleResult() == VkConstants.VK_SUCCESS && serial > maxMacIdleSerial {
      maxMacIdleSerial = serial
    }
  }

  private func DisposeCore(afterLoss bool, idle bool) {
    if disposed || (!afterLoss && terminal) { return }
    if !afterLoss && !idle {
      let r = WaitDeviceIdleResult()
      if r != VkConstants.VK_SUCCESS {
        MarkTeardownFailed(r)
        return
      }
    }
    disposed = true
    AppDomain.CurrentDomain.ProcessExit -= processExit
    if afterLoss { refs = 0 }
    TryDispose(QueueWorker)
    TryDispose(PrimitiveState)
    if afterLoss {
      vkIgnore(() -> { PipelineCache.DisposeAfterDeviceLoss() })
      vkIgnore(() -> { ImageResources.DisposeAfterDeviceLoss() })
    } else {
      TryDispose(PipelineCache)
      vkIgnore(() -> { ImageResources.Collect(uint64.MaxValue) })
      TryDispose(ImageResources)
      TryDispose(ImageIdentityRegistry)
      if Object.ReferenceEquals(retainedRegistry, ImageIdentityRegistry) { retainedRegistry = nil }
    }
    TryDispose(MemoryAllocator)
    if GraphicsTimeline != VkSemaphore.Null {
      vkIgnore(() -> { Dispatch.vkDestroySemaphore(Device, GraphicsTimeline, nil) })
      vkIgnore(() -> { sharedAcc?.Release() })
    }
    let dropAcc = (cond bool, fn Action) -> {
      if !cond { return }
      fn()
      sharedAcc?.Release()
    }
    dropAcc(Device != VkDevice.Null && canDestroyDev, () -> { Dispatch.vkDestroyDevice(Device, nil) })
    dropAcc(published && messengerCreated && Instance != VkInstance.Null
      && InstanceDispatch.vkDestroyDebugUtilsMessengerEXT != nil,
      () -> { InstanceDispatch.vkDestroyDebugUtilsMessengerEXT(Instance, messenger, nil) })
    dropAcc(published && Instance != VkInstance.Null && canDestroyInst,
      () -> { InstanceDispatch.vkDestroyInstance(Instance, nil) })
    validation?.KeepAlive()
    if Object.ReferenceEquals(current, this) { current = nil }
    vkIgnore(releaseLoader)
  }

  internal func DisposeAfterDeviceLoss() -> DisposeCore(true, true)
  public func Dispose() -> DisposeCore(false, false)
}

internal unsafe sealed class VulkanSharedLease : IDisposable {
  internal let Runtime VulkanSharedRuntime
  private var disposed bool

  internal init(nativeOwner VulkanSharedRuntime) { Runtime = nativeOwner }
  internal prop Disposed bool { get -> disposed || Runtime.Disposed }

  private func ReleaseCore(idle bool) bool {
    if disposed { return false }
    disposed = true
    return idle ? Runtime.ReleaseLeaseAfterIdle() : Runtime.ReleaseLease()
  }

  internal func Release() bool -> ReleaseCore(false)
  internal func ReleaseAfterIdle() bool -> ReleaseCore(true)

  internal func AbandonAfterDeviceLoss() {
    if disposed { return }
    disposed = true
    Runtime.AbandonLeaseAfterDeviceLoss()
  }

  public func Dispose() -> Release()
}

internal sealed class VulkanTerminalFailure(error Exception, sharedRuntime bool) {
  internal let Error Exception = error
  internal let SharedRuntime bool = sharedRuntime
  internal var Reported bool
  internal var Propagate bool
}

internal interface IVulkanRecoveryParticipant {
  func DrainStartupForRecovery() bool;
  func RecoveryRuntime() VulkanSharedLease?;
  func ServiceRecoveryQueueCompletion();
  func ServiceExternalImageCompletion();
  func AbandonForDeviceRecovery();
  func RebuildAfterDeviceRecovery();
  func FinishDeviceRecovery();
  func RecordDeviceRecovery(result VkResult, oldGeneration uint64, targetCount int32);
  func RecordDeviceRecoveryFailure(result VkResult);
  func CleanupFailedDeviceRecovery();
  func MarkRecoveryTerminal(failure VulkanTerminalFailure);
}

internal class VulkanDeviceRecoveryCoordinator {
  shared {
    private let targets List[IVulkanRecoveryParticipant] = List[IVulkanRecoveryParticipant](8)
    private var inProgress bool
    private var sharedFailure VulkanTerminalFailure?
    private var prevLoss int64
    private var lastLoss int64

    internal prop PendingFailure VulkanTerminalFailure? {
      get -> sharedFailure?.Reported == false ? sharedFailure : nil
    }
    internal prop Count int32 { get -> targets.Count }

    internal func ResetForTest() {
      sharedFailure = nil
      prevLoss = 0L
      lastLoss = 0L
      VulkanSharedRuntime.ClearTerminalFailureForTest()
    }

    private func FailShared(r VkResult, err InvalidOperationException) VulkanTerminalFailure {
      if let cur = sharedFailure { return cur }
      let f = VulkanTerminalFailure(err, true)
      sharedFailure = f
      VulkanSharedRuntime.MarkGlobalTerminalFailure(r)
      return f
    }

    internal func Register(target IVulkanRecoveryParticipant) {
      vkNotNull(!Object.ReferenceEquals(target, nil), "target")
      for t in targets { if Object.ReferenceEquals(t, target) { return } }
      targets.Add(target)
    }

    internal func Unregister(target IVulkanRecoveryParticipant) {
      for i in 0 ... targets.Count {
        if Object.ReferenceEquals(targets[i], target) {
          targets.RemoveAt(i)
          return
        }
      }
    }

    internal func ServiceQueueCompletions(excluding IVulkanRecoveryParticipant?) {
      for t in targets {
        if !Object.ReferenceEquals(t, excluding) { t.ServiceRecoveryQueueCompletion() }
      }
    }

    internal func ServiceExternalImageCompletions() {
      for t in targets { t.ServiceExternalImageCompletion() }
    }

    internal func Recover(r VkResult) VulkanTerminalFailure? {
      if let f = sharedFailure { return f }
      if inProgress || targets.Count == 0 {
        return FailShared(r, InvalidOperationException("Vulkan device recovery failed"))
      }
      let first = targets[0]
      var desktop = false
      for t in targets {
        if !t.DrainStartupForRecovery() { return nil }
        desktop = desktop || (t as VulkanWindowTarget?)?.HasDesktopHost == true
      }
      inProgress = true
      try {
        let old = vkReq(first.RecoveryRuntime(), "Vulkan shared runtime is unavailable during recovery")
        old.Runtime.MarkDeviceLost()
        old.Runtime.QuiesceQueueAfterDeviceLoss()
        if desktop && RendererSelection.Resolve() == RendererPreference.Automatic
          && !VulkanDrivers.ExplicitlyConfigured && SdlHost.SupportsBuiltinSoftwarePresentation() {
          let now = Stopwatch.GetTimestamp()
          vkCheck(prevLoss == 0L || now - prevLoss >= 30L * Stopwatch.Frequency,
            "Vulkan device lost three times within 30 seconds")
          prevLoss = lastLoss
          lastLoss = now
        }
        for t in targets { t.AbandonForDeviceRecovery() }
        VulkanSharedRuntime.DiscardAfterDeviceLoss()
        first.RebuildAfterDeviceRecovery()
        for t in targets {
          if !Object.ReferenceEquals(t, first) { t.RebuildAfterDeviceRecovery() }
        }
        if let f = sharedFailure { throw f.Error }
        for t in targets { t.FinishDeviceRecovery() }
        first.RecordDeviceRecovery(r, old.Runtime.Generation, targets.Count)
        inProgress = false
        return nil
      } catch (err Exception) {
        first.RecordDeviceRecoveryFailure(r)
        VulkanSharedRuntime.QuiescePublishedQueueAfterDeviceLoss()
        for t in targets { t.CleanupFailedDeviceRecovery() }
        vkIgnore(() -> { VulkanSharedRuntime.DiscardAfterDeviceLoss() })
        inProgress = false
        let f = FailShared(r,
          InvalidOperationException("Vulkan device recovery failed: " + err.Message, err))
        for t in targets { t.MarkRecoveryTerminal(f) }
        return f
      }
    }
  }
}
