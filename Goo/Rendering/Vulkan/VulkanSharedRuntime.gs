package Goo

import System
import System.Threading
import System.Diagnostics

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

internal data struct VulkanGraphicsQueueCore(Timeline VkSemaphore, Worker VulkanQueueWorker) { }

internal unsafe sealed class VulkanSharedRuntime : IDisposable {
  private let instance VkInstance
  private let instanceDispatch VkInstanceDispatch
  private let physicalDevice VkPhysicalDevice
  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let graphicsQueue VkQueue
  private let presentQueue VkQueue
  private let graphicsTimeline VkSemaphore
  private var lastTracedGraphicsSerial uint64
  private var highestMacIdleSerial uint64
  private let queueWorker VulkanQueueWorker
  private let processExit EventHandler
  private let graphicsFamilyIndex uint32
  private let presentFamilyIndex uint32
  private let deviceWaitIdleAddress nint
  private let instanceMaintenanceVariant VulkanSwapchainMaintenanceVariant
  private let swapchainMaintenanceVariant VulkanSwapchainMaintenanceVariant
  private let facts VulkanSharedDeviceFacts
  private let maxStorageBufferRange VkDeviceSize
  private let resourcePolicy VulkanResourcePolicy
  private let memoryAllocator VulkanMemoryAllocator
  private let imageResources VulkanImageResources
  private let pipelineCache VulkanPipelineCache
  private let primitiveState VulkanSharedPrimitiveState
  private let imageIdentityRegistry VulkanImageIdentityRegistry
  private let objectAccounting VulkanObjectAccounting?
  private let sharedObjectAccounting VulkanObjectAccounting?
  private let diagnostics VulkanDiagnostics?
  private let debugUtilsEnabled bool
  private let validation VulkanDiagnosticsValidation?
  private let validationMessenger VkDebugUtilsMessengerEXT
  private let validationMessengerCreated bool
  private let instanceDestroyAvailable bool
  private let deviceDestroyAvailable bool
  private let enabledInstanceExtensions []string
  private let surfacePresentationReady bool
  private let releaseLoader Action
  private let generation uint64
  private var references int32
  private var deviceLost bool
  private var terminal bool
  private var terminalIdleResult VkResult = VkConstants.VK_SUCCESS
  private var disposed bool
  private var published bool

  shared {
    private var current VulkanSharedRuntime?
    private var generationSeed uint64
    private var logicalImageIdentityRegistry VulkanImageIdentityRegistry?
    private var terminalFailure bool
    private var terminalFailureResult VkResult = VkConstants.VK_SUCCESS
    private var testFailNextGraphicsSubmission int32

    private func CreateGraphicsQueueCore(device VkDevice, dispatch VkDeviceDispatch,
      queue VkQueue, presentQueue VkQueue, accounting VulkanObjectAccounting?) VulkanGraphicsQueueCore{
        var timeline VkSemaphore
        var accounted bool
        var typeInfo = VkSemaphoreTypeCreateInfo{
          sType: VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_TYPE_CREATE_INFO,
          pNext: nil,
          semaphoreType: VkConstants.VK_SEMAPHORE_TYPE_TIMELINE,
          initialValue: 0uL,
        }
        var createInfo = VkSemaphoreCreateInfo{
          sType: VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_CREATE_INFO,
          pNext: *void(&typeInfo),
          flags: 0u,
        }
        try {
          let createSemaphore = dispatch.vkCreateSemaphore
          let result = createSemaphore(device, &createInfo, nil, &timeline)
          if result != VkConstants.VK_SUCCESS || timeline == VkSemaphore.Null {
            throw InvalidOperationException("vkCreateSemaphore failed for graphics timeline: "
              +result.ToString())
          }
          if let objects = accounting {
            objects.Allocate()
            accounted = true
          }
          return VulkanGraphicsQueueCore(timeline,
            VulkanQueueWorker(queue, dispatch, timeline, presentQueue))
        } catch (error Exception) {
          if timeline != VkSemaphore.Null {
            let destroySemaphore = dispatch.vkDestroySemaphore
            try { destroySemaphore(device, timeline, nil) } catch (cleanup Exception) { }
          }
          if accounted {
            if let objects = accounting {
              try { objects.Release() } catch (cleanup Exception) { }
            }
          }
          rethrow
        }
      }

    internal func FailNextGraphicsSubmissionForTest() {
      Interlocked.Exchange(ref testFailNextGraphicsSubmission, 1)
    }

    internal func TakeTestGraphicsSubmissionFailure() bool -> Interlocked.Exchange(ref testFailNextGraphicsSubmission, 0) != 0

    internal func DrainTestGraphicsSubmissionFailure() VkResult {
      if let owner = current {
        return owner.WaitDeviceIdleResult()
      }
      return VkConstants.VK_ERROR_INITIALIZATION_FAILED
    }

    internal func EnsureMacCommandBuffersRetired(device VkDevice, serial uint64) {
      if !OperatingSystem.IsMacOS() || serial == 0uL || device == VkDevice.Null { return }
      if let owner = current {
        if owner.device == device { owner.EnsureMacCommandBuffersRetired(serial) }
      }
    }

    internal func HoldQueueSubmitForMailboxForTest(mailbox VulkanQueueMailbox) {
      VulkanQueueWorker.HoldSubmitForMailboxForTest(mailbox)
    }

    internal func HoldQueuePresentForMailboxForTest(mailbox VulkanQueueMailbox) {
      VulkanQueueWorker.HoldPresentForMailboxForTest(mailbox)
    }

    internal func ReleaseHeldQueueCallForTest() {
      VulkanQueueWorker.ReleaseHeldQueueCallForTest()
    }

    internal func WaitForHeldQueueCallForTest(timeoutMs int32) bool -> VulkanQueueWorker.WaitForHeldQueueCallForTest(timeoutMs)

    internal func DeferNextQueueEnqueueForTest() {
      VulkanQueueWorker.DeferNextEnqueueForTest()
    }

    internal prop QueueEnqueueDeferralCountForTest int64{
      get -> VulkanQueueWorker.EnqueueDeferralCountForTest
    }

    internal prop HasPublishedRuntime bool { get -> current != nil }

    internal func TryAcquire() VulkanSharedLease? {
      if current?.DeviceLost == true {
        if let failure = VulkanDeviceRecoveryCoordinator.Recover(VkConstants.VK_ERROR_DEVICE_LOST) {
          throw failure.Error
        }
      }
      if let owner = current {
        if owner.DeviceLost {
          throw InvalidOperationException("Vulkan shared runtime device is lost")
        }
        if owner.Terminal {
          throw InvalidOperationException("Vulkan shared runtime is terminal after idle failure")
        }
        return owner.AcquireLease()
      }
      if terminalFailure {
        throw InvalidOperationException(
          "Vulkan shared runtime is terminal after idle failure: "
          +int32(terminalFailureResult).ToString())
      }
      return nil
    }

    internal func Create(nativeInstance VkInstance, nativeInstanceDispatch VkInstanceDispatch,
      nativePhysicalDevice VkPhysicalDevice, nativeDevice VkDevice,
      nativeDispatch VkDeviceDispatch, nativeGraphicsQueue VkQueue,
      nativeGraphicsFamilyIndex uint32,
      nativeDeviceWaitIdleAddress nint,
      nativeInstanceMaintenanceVariant VulkanSwapchainMaintenanceVariant,
      nativeSwapchainMaintenanceVariant VulkanSwapchainMaintenanceVariant,
      nativeFacts VulkanSharedDeviceFacts,
      nativePipelineCacheUuid * uint8,
      nativeMemoryProperties VkPhysicalDeviceMemoryProperties,
      nativeMaxMemoryAllocationCount uint32,
      nativeMaxStorageBufferRange uint32,
      nativeNonCoherentAtomSize VkDeviceSize,
      nativeBufferImageGranularity VkDeviceSize,
      nativeMemoryBudgetAvailable bool,
      nativeDiagnostics VulkanDiagnostics?,
      nativeDebugUtilsEnabled bool,
      nativeValidation VulkanDiagnosticsValidation?,
      nativeValidationMessenger VkDebugUtilsMessengerEXT,
      nativeValidationMessengerCreated bool,
      nativeInstanceDestroyAvailable bool,
      nativeDeviceDestroyAvailable bool,
      nativeObjectAccounting VulkanObjectAccounting?,
      nativeSharedObjectAccounting VulkanObjectAccounting?,
      nativeHost VulkanSurfaceHost,
      nativePresentQueue VkQueue = default(VkQueue),
      nativePresentFamilyIndex uint32 = 0u,
      nativeEnabledInstanceExtensions ([]string)? = nil,
      nativeSurfacePresentationReady bool = true) VulkanSharedLease{
        if current != nil {
          throw InvalidOperationException("Vulkan shared runtime is already published")
        }
        if terminalFailure {
          throw InvalidOperationException(
            "Vulkan shared runtime is terminal after idle failure: "
            +int32(terminalFailureResult).ToString())
        }
        if generationSeed == uint64.MaxValue {
          throw OverflowException("Vulkan shared runtime generation overflow")
        }
        if nativeMaxStorageBufferRange == 0u {
          throw ArgumentOutOfRangeException("nativeMaxStorageBufferRange")
        }
        generationSeed = generationSeed + 1uL
        var allocator VulkanMemoryAllocator? = nil
        var imageResources VulkanImageResources? = nil
        var pipelineCache VulkanPipelineCache? = nil
        var primitiveState VulkanSharedPrimitiveState? = nil
        var imageIdentityRegistry VulkanImageIdentityRegistry? = nil
        var createdImageIdentityRegistry bool = false
        var releaseLoader Action?
        let sharedStart = if nativeDiagnostics == nil { 0uL } else { uint64(Stopwatch.GetTimestamp()) }
        try {
          let createdBudget = VulkanMemoryBudgetState(
            nativePhysicalDevice,
            nativeInstanceDispatch,
            nativeMemoryProperties.memoryHeapCount,
            nativeMemoryBudgetAvailable)
          let createdAllocator = VulkanMemoryAllocator(
            nativeDevice,
            nativeDispatch,
            nativeMemoryProperties,
            nativeMaxMemoryAllocationCount,
            nativeNonCoherentAtomSize,
            nativeBufferImageGranularity,
            createdBudget,
            nativeSharedObjectAccounting)
          allocator = createdAllocator
          createdAllocator.ProfileGeneration = generationSeed
          createdAllocator.RefreshBudget()
          let createdResourcePolicy = CreateVulkanResourcePolicy(nativeMaxStorageBufferRange)
          let createdImageResources = VulkanImageResources(
            nativeDevice,
            nativeDispatch,
            createdAllocator,
            createdResourcePolicy.ImageInitialResourceCapacity,
            createdResourcePolicy.ImageInitialLogicalCapacity,
            createdResourcePolicy.ImageStagingInitialBytes,
            createdResourcePolicy.ImageStagingHardBytes,
            createdResourcePolicy.ImageUploadInitialRangeCapacity,
            nativeDiagnostics,
            generationSeed,
            nativeSharedObjectAccounting)
          imageResources = createdImageResources
          let cacheStart = if nativeDiagnostics == nil { 0uL } else { uint64(Stopwatch.GetTimestamp()) }
          let createdPipelineCache = VulkanPipelineCache(
            nativeDevice,
            nativeDispatch,
            nativeFacts.VendorId,
            nativeFacts.DeviceId,
            nativeFacts.DriverVersion,
            nativePipelineCacheUuid,
            nativeSharedObjectAccounting)
          pipelineCache = createdPipelineCache
          if cacheStart != 0uL {
            if let current = nativeDiagnostics {
              current.RecordStage(
                0uL, 0uL, 0uL, 0uL, 0uL, 0uL, 0uL, 0uL, 0uL,
                VulkanDiagnosticEventIds.PipelineCacheLoad,
                VulkanDiagnosticCategories.Pipeline,
                cacheStart,
                uint64(Stopwatch.GetTimestamp()))
            }
          }
          let createdPrimitiveState = VulkanSharedPrimitiveState(
            nativeDevice,
            nativeDispatch,
            createdPipelineCache,
            createdImageResources,
            generationSeed,
            nativeSharedObjectAccounting)
          primitiveState = createdPrimitiveState
          let identityRegistry = if let retained = logicalImageIdentityRegistry {
            retained
          } else {
            let created = VulkanImageIdentityRegistry(createdResourcePolicy.ImageIdentityInitialCapacity)
            logicalImageIdentityRegistry = created
            createdImageIdentityRegistry = true
            created
          }
          imageIdentityRegistry = identityRegistry
          releaseLoader = nativeHost.RetainVulkanLibrary()
          let owner = VulkanSharedRuntime(
            nativeInstance,
            nativeInstanceDispatch,
            nativePhysicalDevice,
            nativeDevice,
            nativeDispatch,
            nativeGraphicsQueue,
            nativeGraphicsFamilyIndex,
            nativeDeviceWaitIdleAddress,
            nativeInstanceMaintenanceVariant,
            nativeSwapchainMaintenanceVariant,
            nativeFacts,
            nativeMaxStorageBufferRange,
            createdResourcePolicy,
            createdAllocator,
            createdImageResources,
            createdPipelineCache,
            createdPrimitiveState,
            identityRegistry,
            nativeDiagnostics,
            nativeDebugUtilsEnabled,
            nativeValidation,
            nativeValidationMessenger,
            nativeValidationMessengerCreated,
            nativeInstanceDestroyAvailable,
            nativeDeviceDestroyAvailable,
            generationSeed,
            nativeObjectAccounting,
            nativeSharedObjectAccounting,
            releaseLoader,
            nativePresentQueue,
            nativePresentFamilyIndex,
            nativeEnabledInstanceExtensions ?? Array.Empty[string](),
            nativeSurfacePresentationReady)
          if sharedStart != 0uL {
            if let current = nativeDiagnostics {
              current.RecordStage(
                0uL, 0uL, 0uL, 0uL, 0uL, 0uL, 0uL, 0uL, 0uL,
                VulkanDiagnosticEventIds.SharedResources,
                VulkanDiagnosticCategories.Runtime,
                sharedStart,
                uint64(Stopwatch.GetTimestamp()))
            }
          }
          return VulkanSharedLease(owner)
        } catch (error Exception) {
          if createdImageIdentityRegistry {
            if let createdIdentityRegistry = imageIdentityRegistry {
              try { createdIdentityRegistry.Dispose() } catch (cleanup Exception) { }
            }
            logicalImageIdentityRegistry = nil
          }
          if let createdPrimitiveState = primitiveState {
            try { createdPrimitiveState.Dispose() } catch (cleanup Exception) { }
          }
          if let createdPipelineCache = pipelineCache {
            try { createdPipelineCache.Dispose() } catch (cleanup Exception) { }
          }
          if let createdImageResources = imageResources {
            try { createdImageResources.Dispose() } catch (cleanup Exception) { }
          }
          if let createdAllocator = allocator {
            try { createdAllocator.Dispose() } catch (cleanup Exception) { }
          }
          releaseLoader?.Invoke()
          rethrow
        }
      }

    internal func MarkGlobalTerminalFailure(result VkResult) {
      terminalFailure = true
      terminalFailureResult = result
      if current == nil {
        DisposeRetainedLogicalImageIdentityRegistry()
      }
    }

    internal func ClearTerminalFailureForTest() {
      terminalFailure = false
      terminalFailureResult = VkConstants.VK_SUCCESS
      Interlocked.Exchange(ref testFailNextGraphicsSubmission, 0)
    }

    private func DisposeRetainedLogicalImageIdentityRegistry() {
      let retained = logicalImageIdentityRegistry
      logicalImageIdentityRegistry = nil
      if let registry = retained {
        try { registry.Dispose() } catch (cleanup Exception) { }
      }
    }

    internal func QuiescePublishedQueueAfterDeviceLoss() {
      current?.MarkDeviceLost()
      current?.QuiesceQueueAfterDeviceLoss()
    }

    internal func DiscardAfterDeviceLoss() {
      if let owner = current {
        owner.DisposeAfterDeviceLoss()
        current = nil
      }
    }
  }

  internal init(nativeInstance VkInstance, nativeInstanceDispatch VkInstanceDispatch,
    nativePhysicalDevice VkPhysicalDevice, nativeDevice VkDevice,
    nativeDispatch VkDeviceDispatch, nativeGraphicsQueue VkQueue,
    nativeGraphicsFamilyIndex uint32,
    nativeDeviceWaitIdleAddress nint,
    nativeInstanceMaintenanceVariant VulkanSwapchainMaintenanceVariant,
    nativeSwapchainMaintenanceVariant VulkanSwapchainMaintenanceVariant,
    nativeFacts VulkanSharedDeviceFacts, nativeMaxStorageBufferRange uint32,
    nativeResourcePolicy VulkanResourcePolicy,
    nativeAllocator VulkanMemoryAllocator,
    nativeImageResources VulkanImageResources,
    nativePipelineCache VulkanPipelineCache,
    nativePrimitiveState VulkanSharedPrimitiveState,
    nativeImageIdentityRegistry VulkanImageIdentityRegistry,
    nativeDiagnostics VulkanDiagnostics?,
    nativeDebugUtilsEnabled bool,
    nativeValidation VulkanDiagnosticsValidation?,
    nativeValidationMessenger VkDebugUtilsMessengerEXT,
    nativeValidationMessengerCreated bool,
    nativeInstanceDestroyAvailable bool,
    nativeDeviceDestroyAvailable bool, nativeGeneration uint64,
    nativeObjectAccounting VulkanObjectAccounting?,
    nativeSharedObjectAccounting VulkanObjectAccounting?,
    nativeReleaseLoader Action,
    nativePresentQueue VkQueue = default(VkQueue),
    nativePresentFamilyIndex uint32 = 0u,
    nativeEnabledInstanceExtensions ([]string)? = nil,
    nativeSurfacePresentationReady bool = true) {
      if nativeInstance == VkInstance.Null || nativePhysicalDevice == VkPhysicalDevice.Null || nativeDevice == VkDevice.Null {
        throw ArgumentException("Vulkan shared runtime handles cannot be null")
      }
      if nativeMaxStorageBufferRange == 0u {
        throw ArgumentOutOfRangeException("nativeMaxStorageBufferRange")
      }
      if nativeGraphicsQueue == VkQueue.Null {
        throw ArgumentException("Vulkan shared runtime queues cannot be null")
      }
      if nativeImageResources == nil {
        throw ArgumentNullException("nativeImageResources")
      }
      if nativePrimitiveState == nil {
        throw ArgumentNullException("nativePrimitiveState")
      }
      if nativePipelineCache == nil {
        throw ArgumentNullException("nativePipelineCache")
      }
      if nativePrimitiveState.Generation != nativeImageResources.Generation
        || nativePrimitiveState.Generation == 0uL {
          throw ArgumentOutOfRangeException("nativePrimitiveState")
        }
      if nativeImageIdentityRegistry == nil {
        throw ArgumentNullException("nativeImageIdentityRegistry")
      }
      if nativeObjectAccounting == nil && nativeSharedObjectAccounting != nil {
        throw ArgumentException("Vulkan shared object accounting parent is unavailable")
      }
      instance = nativeInstance
      instanceDispatch = nativeInstanceDispatch
      physicalDevice = nativePhysicalDevice
      device = nativeDevice
      dispatch = nativeDispatch
      graphicsQueue = nativeGraphicsQueue
      let resolvedPresentQueue = if nativePresentQueue == VkQueue.Null { nativeGraphicsQueue } else { nativePresentQueue }
      let resolvedPresentFamilyIndex = if nativePresentQueue == VkQueue.Null { nativeGraphicsFamilyIndex } else { nativePresentFamilyIndex }
      presentQueue = resolvedPresentQueue
      let queueCore = VulkanSharedRuntime.CreateGraphicsQueueCore(
        nativeDevice, nativeDispatch, nativeGraphicsQueue, resolvedPresentQueue, nativeSharedObjectAccounting)
      graphicsTimeline = queueCore.Timeline
      queueWorker = queueCore.Worker
      graphicsFamilyIndex = nativeGraphicsFamilyIndex
      presentFamilyIndex = resolvedPresentFamilyIndex
      deviceWaitIdleAddress = nativeDeviceWaitIdleAddress
      instanceMaintenanceVariant = nativeInstanceMaintenanceVariant
      swapchainMaintenanceVariant = nativeSwapchainMaintenanceVariant
      facts = nativeFacts
      maxStorageBufferRange = VkDeviceSize(nativeMaxStorageBufferRange)
      resourcePolicy = nativeResourcePolicy
      memoryAllocator = nativeAllocator
      imageResources = nativeImageResources
      pipelineCache = nativePipelineCache
      primitiveState = nativePrimitiveState
      imageIdentityRegistry = nativeImageIdentityRegistry
      objectAccounting = nativeObjectAccounting
      sharedObjectAccounting = nativeSharedObjectAccounting
      diagnostics = nativeDiagnostics
      debugUtilsEnabled = nativeDebugUtilsEnabled
      validation = nativeValidation
      validationMessenger = nativeValidationMessenger
      validationMessengerCreated = nativeValidationMessengerCreated
      instanceDestroyAvailable = nativeInstanceDestroyAvailable
      deviceDestroyAvailable = nativeDeviceDestroyAvailable
      enabledInstanceExtensions = nativeEnabledInstanceExtensions ?? Array.Empty[string]()
      surfacePresentationReady = nativeSurfacePresentationReady
      releaseLoader = nativeReleaseLoader
      generation = nativeGeneration
      references = 1
      processExit = (_, _) -> {
        primitiveState.StopPipelinePreparation()
        if !queueWorker.Stop(presentTimeoutMs: 5000) {
          let submitted = queueWorker.LastSubmittedGraphicsSubmissionSerial
          if submitted != 0uL { WaitGraphicsSubmission(submitted, UInt64.MaxValue) }
          return
        }
        if WaitDeviceIdleResult() == VkConstants.VK_SUCCESS { pipelineCache.Persist() }
      }
      AppDomain.CurrentDomain.ProcessExit += processExit
    }

  internal prop Instance VkInstance{ get -> instance }
  internal prop ResourcePolicy VulkanResourcePolicy{ get -> resourcePolicy }
  internal prop InstanceDispatch VkInstanceDispatch{ get -> instanceDispatch }
  internal prop PhysicalDevice VkPhysicalDevice{ get -> physicalDevice }
  internal prop Device VkDevice{ get -> device }
  internal prop Dispatch VkDeviceDispatch{ get -> dispatch }
  internal prop GraphicsQueue VkQueue{ get -> graphicsQueue }
  internal prop PresentQueue VkQueue{ get -> presentQueue }
  internal prop GraphicsTimeline VkSemaphore{ get -> graphicsTimeline }
  internal prop QueueWorker VulkanQueueWorker{ get -> queueWorker }
  internal prop GraphicsFamilyIndex uint32{ get -> graphicsFamilyIndex }
  internal prop PresentFamilyIndex uint32{ get -> presentFamilyIndex }
  internal prop DeviceWaitIdleAddress nint{ get -> deviceWaitIdleAddress }
  internal prop InstanceMaintenanceVariant VulkanSwapchainMaintenanceVariant{
    get -> instanceMaintenanceVariant
  }
  internal prop SwapchainMaintenanceVariant VulkanSwapchainMaintenanceVariant{
    get -> swapchainMaintenanceVariant
  }
  internal prop Facts VulkanSharedDeviceFacts{ get -> facts }
  internal prop MaxStorageBufferRange VkDeviceSize{ get -> maxStorageBufferRange }
  internal prop MemoryAllocator VulkanMemoryAllocator{ get -> memoryAllocator }
  internal prop ImageResources VulkanImageResources{ get -> imageResources }
  internal prop PipelineCache VulkanPipelineCache{ get -> pipelineCache }
  internal prop PrimitiveState VulkanSharedPrimitiveState{ get -> primitiveState }
  internal prop ImageIdentityRegistry VulkanImageIdentityRegistry{
    get -> imageIdentityRegistry
  }
  internal prop ObjectAccounting VulkanObjectAccounting? { get -> objectAccounting }
  internal prop Diagnostics VulkanDiagnostics? { get -> diagnostics }
  internal prop DebugUtilsEnabled bool{ get -> debugUtilsEnabled }
  internal prop DeviceLost bool{ get -> deviceLost }
  internal prop Disposed bool{ get -> disposed }
  internal prop Terminal bool{ get -> terminal }
  internal prop TerminalIdleResult VkResult{ get -> terminalIdleResult }
  internal prop Generation uint64{ get -> generation }

  internal func SupportsPresentation(requiredInstanceExtensions []string) bool {
    if !surfacePresentationReady { return false }
    for index in 0 ... requiredInstanceExtensions.Length {
      let ext = requiredInstanceExtensions[index]
      if ext == VkConstants.VK_KHR_PORTABILITY_ENUMERATION_EXTENSION_NAME { continue }
      if !VulkanDeviceBootstrap.ContainsExtensionName(enabledInstanceExtensions, ext) {
        return false
      }
    }
    return true
  }

  internal func Publish() {
    if current != nil || disposed || published {
      throw InvalidOperationException("Vulkan shared runtime cannot be published")
    }
    published = true
    current = this
  }

  internal func EnqueueGraphicsSubmission(mailbox VulkanQueueMailbox,
    validate Action[uint64]) bool{
      if Object.ReferenceEquals(validate, nil) { throw ArgumentNullException("validate") }
      if disposed {
        throw ObjectDisposedException("VulkanSharedRuntime")
      }
      if deviceLost {
        throw InvalidOperationException("Vulkan shared runtime device is lost")
      }
      if terminal {
        throw InvalidOperationException("Vulkan shared runtime is terminal after idle failure")
      }
      return queueWorker.EnqueueSubmit(mailbox, validate)
    }

  internal func DrainAcquiredSemaphore(semaphore VkSemaphore) VkResult {
    if semaphore == VkSemaphore.Null {
      throw ArgumentException("semaphore")
    }
    if disposed {
      return VkConstants.VK_ERROR_INITIALIZATION_FAILED
    }
    if deviceLost {
      return VkConstants.VK_ERROR_DEVICE_LOST
    }
    if terminal {
      return terminalIdleResult
    }
    let mailbox = queueWorker.CreateMailbox(nil)
    mailbox.PrepareSubmit(VkCommandBuffer.Null, semaphore, VkSemaphore.Null)
    if !mailbox.BeginSubmit() {
      throw InvalidOperationException("Vulkan acquire drain mailbox was not idle")
    }
    var serial uint64
    while !queueWorker.EnqueueSubmit(mailbox, (value uint64) -> { serial = value }) {
      if disposed {
        mailbox.CancelSubmit()
        return VkConstants.VK_ERROR_INITIALIZATION_FAILED
      }
      if deviceLost {
        mailbox.CancelSubmit()
        return VkConstants.VK_ERROR_DEVICE_LOST
      }
      if terminal {
        mailbox.CancelSubmit()
        return terminalIdleResult
      }
      Thread.Yield()
    }
    var submitResult VkResult
    while !mailbox.TakeSubmitCompletion(out submitResult) {
      Thread.Yield()
    }
    mailbox.ResetSubmitCompletion()
    if submitResult != VkConstants.VK_SUCCESS {
      if submitResult == VkConstants.VK_ERROR_DEVICE_LOST {
        MarkDeviceLost()
      }
      return submitResult
    }
    return WaitGraphicsSubmission(serial, VkConstants.VK_WHOLE_SIZE)
  }

  internal func GetCompletedGraphicsSubmissionSerial(out value uint64) VkResult {
    value = 0uL
    if disposed {
      return VkConstants.VK_ERROR_INITIALIZATION_FAILED
    }
    if deviceLost {
      return VkConstants.VK_ERROR_DEVICE_LOST
    }
    if terminal {
      return terminalIdleResult
    }
    let getCounter = dispatch.vkGetSemaphoreCounterValue
    let result = getCounter(device, graphicsTimeline, &value)
    if result == VkConstants.VK_ERROR_DEVICE_LOST {
      MarkDeviceLost()
    }
    if let recorder = FrameRecorder.Current {
      if result == VkConstants.VK_SUCCESS && value > lastTracedGraphicsSerial {
        lastTracedGraphicsSerial = value
        recorder.Instant(VulkanDiagnosticEventIds.Submit, VulkanDiagnosticCategories.Timing,
          FrameTraceContext{SubmissionId: value, DeviceId: uint64(device), DeviceGeneration: generation},
          source: "graphics.completion-observed")
      }
    }
    return result
  }

  internal func PollGraphicsSubmission(serial uint64) VkResult {
    if serial == 0uL { throw ArgumentOutOfRangeException("serial") }
    let result = GetCompletedGraphicsSubmissionSerial(out var completed)
    if result != VkConstants.VK_SUCCESS { return result }
    return if completed >= serial { VkConstants.VK_SUCCESS } else { VkConstants.VK_NOT_READY }
  }

  internal func WaitGraphicsSubmission(serial uint64, timeout uint64) VkResult {
    if serial == 0uL { throw ArgumentOutOfRangeException("serial") }
    if disposed { return VkConstants.VK_ERROR_INITIALIZATION_FAILED }
    if deviceLost { return VkConstants.VK_ERROR_DEVICE_LOST }
    if terminal { return terminalIdleResult }
    var semaphore = graphicsTimeline
    var value = serial
    var waitInfo = VkSemaphoreWaitInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_WAIT_INFO,
      pNext: nil,
      flags: 0u,
      semaphoreCount: 1u,
      pSemaphores: &semaphore,
      pValues: &value,
    }
    let waitSemaphores = dispatch.vkWaitSemaphores
    let result = waitSemaphores(device, &waitInfo, timeout)
    if result == VkConstants.VK_ERROR_DEVICE_LOST { MarkDeviceLost() }
    return result
  }

  private func AcquireLease() VulkanSharedLease {
    if disposed {
      throw ObjectDisposedException("VulkanSharedRuntime")
    }
    if deviceLost {
      throw InvalidOperationException("Vulkan shared runtime device is lost")
    }
    if terminal {
      throw InvalidOperationException("Vulkan shared runtime is terminal after idle failure")
    }
    if references == Int32.MaxValue {
      throw OverflowException("Vulkan shared runtime reference count overflow")
    }
    references = references + 1
    return VulkanSharedLease(this)
  }

  private func ReleaseLeaseCore(alreadyIdle bool) bool {
    if disposed {
      return false
    }
    if references <= 0 {
      throw InvalidOperationException("Vulkan shared runtime lease count is invalid")
    }
    references = references - 1
    if references == 0 {
      DisposeWithIdleState(alreadyIdle)
      if disposed {
        return true
      }
      return false
    }
    return false
  }

  internal func ReleaseLease() bool -> ReleaseLeaseCore(false)

  internal func ReleaseLeaseAfterIdle() bool -> ReleaseLeaseCore(true)

  internal func AbandonLeaseAfterDeviceLoss() {
    if disposed {
      return
    }
    if references <= 0 {
      throw InvalidOperationException("Vulkan shared runtime lease count is invalid")
    }
    references = references - 1
  }

  internal func MarkDeviceLost() {
    if !disposed {
      deviceLost = true
      queueWorker.MarkFaulted()
    }
  }

  internal func QuiesceQueueAfterDeviceLoss() {
    queueWorker.QuiesceAfterDeviceLoss()
  }

  internal func MarkTeardownFailed(result VkResult) {
    if disposed {
      return
    }
    terminal = true
    terminalIdleResult = result
    terminalFailure = true
    terminalFailureResult = result
    queueWorker.MarkFaulted()
    VulkanSharedRuntime.DisposeRetainedLogicalImageIdentityRegistry()
    if result == VkConstants.VK_ERROR_DEVICE_LOST {
      deviceLost = true
    }
  }

  internal func WaitDeviceIdleResult() VkResult {
    if terminal {
      return terminalIdleResult
    }
    if deviceLost {
      return VkConstants.VK_ERROR_DEVICE_LOST
    }
    if disposed || device == VkDevice.Null || deviceWaitIdleAddress == nint(0) {
      return VkConstants.VK_ERROR_INITIALIZATION_FAILED
    }
    let nullable = deviceWaitIdleAddress as (unmanaged[Cdecl](VkDevice) -> VkResult)?
    if nullable == nil {
      return VkConstants.VK_ERROR_INITIALIZATION_FAILED
    }
    let deviceWaitIdleFunction = nullable
    let submitted = queueWorker.LastSubmittedGraphicsSubmissionSerial
    var result VkResult
    {
      using let profile = FrameProfileScope(FrameProfileStage.DeviceIdle)
      if Object.ReferenceEquals(queueWorker.GraphicsQueueGate, queueWorker.PresentQueueGate) {
        lock queueWorker.GraphicsQueueGate { result = deviceWaitIdleFunction(device) }
      } else {
        lock queueWorker.GraphicsQueueGate {
          lock queueWorker.PresentQueueGate { result = deviceWaitIdleFunction(device) }
        }
      }
    }
    if result == VkConstants.VK_SUCCESS && submitted > highestMacIdleSerial {
      highestMacIdleSerial = submitted
    }
    if result == VkConstants.VK_ERROR_DEVICE_LOST {
      MarkDeviceLost()
    }
    return result
  }

  internal func EnsureMacCommandBuffersRetired(serial uint64) {
    if !OperatingSystem.IsMacOS() || serial == 0uL || serial <= highestMacIdleSerial
      || disposed || deviceLost || terminal {
      return
    }
    let result = WaitDeviceIdleResult()
    if result == VkConstants.VK_SUCCESS && serial > highestMacIdleSerial {
      highestMacIdleSerial = serial
    }
  }

  private func DisposeWithIdleState(alreadyIdle bool) {
    if disposed || terminal {
      return
    }
    var idleResult VkResult = VkConstants.VK_SUCCESS
    if !alreadyIdle {
      idleResult = WaitDeviceIdleResult()
    }
    if idleResult != VkConstants.VK_SUCCESS {
      MarkTeardownFailed(idleResult)
      return
    }
    disposed = true
    AppDomain.CurrentDomain.ProcessExit -= processExit
    try { queueWorker.Dispose() } catch (cleanup Exception) { }
    try { primitiveState.Dispose() } catch (cleanup Exception) { }
    try { pipelineCache.Dispose() } catch (cleanup Exception) { }
    try { imageResources.Collect(uint64.MaxValue) } catch (cleanup Exception) { }
    try { imageResources.Dispose() } catch (cleanup Exception) { }
    try { imageIdentityRegistry.Dispose() } catch (cleanup Exception) { }
    if Object.ReferenceEquals(logicalImageIdentityRegistry, imageIdentityRegistry) {
      logicalImageIdentityRegistry = nil
    }
    try { memoryAllocator.Dispose() } catch (cleanup Exception) { }
    DestroyNativeResources()
  }

  internal func DisposeAfterDeviceLoss() {
    if disposed {
      return
    }
    disposed = true
    AppDomain.CurrentDomain.ProcessExit -= processExit
    references = 0
    try { queueWorker.Dispose() } catch (cleanup Exception) { }
    try { primitiveState.Dispose() } catch (cleanup Exception) { }
    try { pipelineCache.DisposeAfterDeviceLoss() } catch (cleanup Exception) { }
    try { imageResources.DisposeAfterDeviceLoss() } catch (cleanup Exception) { }
    try { memoryAllocator.Dispose() } catch (cleanup Exception) { }
    DestroyNativeResources()
  }

  private func DestroyNativeResources() {
    if graphicsTimeline != VkSemaphore.Null {
      let destroySemaphore = dispatch.vkDestroySemaphore
      try { destroySemaphore(device, graphicsTimeline, nil) } catch (cleanup Exception) { }
      if let accounting = sharedObjectAccounting {
        try { accounting.Release() } catch (cleanup Exception) { }
      }
    }
    if device != VkDevice.Null && deviceDestroyAvailable {
      let destroyDevice = dispatch.vkDestroyDevice
      destroyDevice(device, nil)
      if let accounting = sharedObjectAccounting {
        accounting.Release()
      }
    }
    if published && validationMessengerCreated && instance != VkInstance.Null
      && instanceDispatch.vkDestroyDebugUtilsMessengerEXT != nil {
        let destroyMessenger = instanceDispatch.vkDestroyDebugUtilsMessengerEXT
        destroyMessenger(instance, validationMessenger, nil)
        if let accounting = sharedObjectAccounting {
          accounting.Release()
        }
      }
    if published && instance != VkInstance.Null && instanceDestroyAvailable {
      let destroyInstance = instanceDispatch.vkDestroyInstance
      destroyInstance(instance, nil)
      if let accounting = sharedObjectAccounting {
        accounting.Release()
      }
    }
    if let currentValidation = validation {
      currentValidation.KeepAlive()
    }
    if Object.ReferenceEquals(current, this) { current = nil }
    try { releaseLoader() } catch (cleanup Exception) { }
  }

  public func Dispose() {
    DisposeWithIdleState(false)
  }

}

internal unsafe sealed class VulkanSharedLease : IDisposable {
  internal let Runtime VulkanSharedRuntime
  private var disposed bool

  internal init(nativeOwner VulkanSharedRuntime) {
    Runtime = nativeOwner
  }

  internal prop Disposed bool{ get -> disposed || Runtime.Disposed }

  private func ReleaseCore(alreadyIdle bool) bool {
    if disposed {
      return false
    }
    disposed = true
    return if alreadyIdle { Runtime.ReleaseLeaseAfterIdle() } else { Runtime.ReleaseLease() }
  }

  internal func Release() bool -> ReleaseCore(false)

  internal func ReleaseAfterIdle() bool -> ReleaseCore(true)

  internal func AbandonAfterDeviceLoss() {
    if disposed {
      return
    }
    disposed = true
    Runtime.AbandonLeaseAfterDeviceLoss()
  }

  public func Dispose() {
    Release()
  }
}
