package Goo.Embedding

import Goo
import System
import System.Threading

public unsafe sealed partial class GpuSurfaceSession {
  private var commandPool VkCommandPool
  private let releaseCommands []VkCommandBuffer = [FrameCapacity]VkCommandBuffer
  private let releaseMailboxes []VulkanQueueMailbox? = [FrameCapacity]VulkanQueueMailbox?

  private func ReadDeviceIdentity() {
    var identity = VkPhysicalDeviceIDProperties{ sType: VkExternalConstants.PhysicalDeviceIdProperties }
    var properties = VkPhysicalDeviceProperties2{ sType: VkExternalConstants.PhysicalDeviceProperties2, pNext: *void(&identity) }
    let getProperties = Runtime.Runtime.InstanceDispatch.vkGetPhysicalDeviceProperties2
    getProperties(Runtime.Runtime.PhysicalDevice, &properties)
    for index in 0 ... 16 {
      deviceUuid[index] = identity.deviceUUID[index]
      driverUuid[index] = identity.driverUUID[index]
    }
    if OperatingSystem.IsWindows() && identity.deviceLUIDValid != 0u {
      let luid = [8]uint8
      for index in 0 ... 8 { luid[index] = identity.deviceLUID[index] }
      adapterLuid = luid
      adapterNodeMask = unchecked(int32(identity.deviceNodeMask))
    }
  }

  private func ImportReady(frame GpuSurfaceFrameLease) GpuSurfaceStatus {
    let sync = frame.Sync
    if sync.ImageLayout != VkConstants.VK_IMAGE_LAYOUT_GENERAL && sync.ImageLayout != VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL {
      return GpuSurfaceStatus.UnsupportedSynchronization
    }
    let queueFamily = unchecked(uint32(sync.QueueFamily))
    if queueFamily != VkExternalConstants.QueueFamilyExternal
      && (queueFamily != VkExternalConstants.QueueFamilyForeign || !Runtime.Runtime.Dispatch.ForeignQueueFamily) {
      return GpuSurfaceStatus.UnsupportedSynchronization
    }
    if sync.Kind == GpuSurfaceSyncKind.AlreadyComplete {
      frame.Ready = true
      return GpuSurfaceStatus.Success
    }
    if sync.Kind == GpuSurfaceSyncKind.MetalSharedEvent { return ImportMetalReady(frame) }
    let syncFd = sync.Kind == GpuSurfaceSyncKind.SyncFd
    if (!syncFd && !sync.Timeline) || (syncFd && (sync.Timeline || sync.Value != 0L)) {
      return GpuSurfaceStatus.UnsupportedSynchronization
    }
    let handleType = switch sync.Kind {
      case GpuSurfaceSyncKind.OpaqueFdSemaphore: VkExternalConstants.SemaphoreOpaqueFd
      case GpuSurfaceSyncKind.SyncFd: VkExternalConstants.SemaphoreSyncFd
      case GpuSurfaceSyncKind.OpaqueWin32Semaphore: VkExternalConstants.SemaphoreOpaqueWin32
      case GpuSurfaceSyncKind.D3D12Fence: VkExternalConstants.SemaphoreD3D12Fence
      default: 0u
    }
    if handleType == 0u || (Runtime.Runtime.Dispatch.ExternalSemaphoreKinds & handleType) == 0u {
      return GpuSurfaceStatus.UnsupportedSynchronization
    }
    guard let original = sync.Handle else { throw ArgumentException("A synchronization handle is required", "ready") }
    guard let duplicate = ExternalNativeHandle.Duplicate(original, OperatingSystem.IsWindows()) else {
      return GpuSurfaceStatus.Failed
    }
    using let handle = duplicate
    let dispatch = Runtime.Runtime.Dispatch
    var typeInfo = VkSemaphoreTypeCreateInfo{ sType: VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_TYPE_CREATE_INFO,
      semaphoreType: if syncFd { 0 } else { VkConstants.VK_SEMAPHORE_TYPE_TIMELINE } }
    var externalInfo = VkPhysicalDeviceExternalSemaphoreInfo{ sType: VkExternalConstants.PhysicalDeviceExternalSemaphoreInfo, pNext: *void(&typeInfo), handleType: handleType }
    var properties = VkExternalSemaphoreProperties{ sType: VkExternalConstants.ExternalSemaphoreProperties }
    let getProperties = Runtime.Runtime.InstanceDispatch.vkGetPhysicalDeviceExternalSemaphoreProperties
    getProperties(Runtime.Runtime.PhysicalDevice, &externalInfo, &properties)
    if (properties.externalSemaphoreFeatures & VkExternalConstants.ExternalSemaphoreFeatureImportable) == 0u {
      return GpuSurfaceStatus.UnsupportedSynchronization
    }
    var semaphore VkSemaphore
    var dependency ExternalNativeHandle?
    var accepted bool = false
    try {
      dependency = ExternalNativeHandle.Duplicate(original, OperatingSystem.IsWindows())
      if dependency == nil { return GpuSurfaceStatus.Failed }
      var createInfo = VkSemaphoreCreateInfo{ sType: VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_CREATE_INFO, pNext: *void(&typeInfo) }
      let createSemaphore = dispatch.vkCreateSemaphore
      var result = createSemaphore(Runtime.Runtime.Device, &createInfo, nil, &semaphore)
      if result != VkConstants.VK_SUCCESS { return GpuSurfaceStatus.Failed }
      if OperatingSystem.IsWindows() {
        var importInfo = VkImportSemaphoreWin32HandleInfoKHR{ sType: VkExternalConstants.ImportSemaphoreWin32HandleInfo, semaphore: semaphore,
          handleType: handleType, handle: handle.DangerousGetHandle() }
        let importSemaphore = dispatch.vkImportSemaphoreWin32HandleKHR
        result = importSemaphore(Runtime.Runtime.Device, &importInfo)
      } else {
        var importInfo = VkImportSemaphoreFdInfoKHR{ sType: VkExternalConstants.ImportSemaphoreFdInfo, semaphore: semaphore,
          flags: if syncFd { VkExternalConstants.SemaphoreImportTemporary } else { 0u }, handleType: handleType, fd: int32(handle.DangerousGetHandle()) }
        let importSemaphore = dispatch.vkImportSemaphoreFdKHR
        result = importSemaphore(Runtime.Runtime.Device, &importInfo)
        if result == VkConstants.VK_SUCCESS { handle.SetHandleAsInvalid() }
      }
      if result != VkConstants.VK_SUCCESS {
        return if result == VkConstants.VK_ERROR_DEVICE_LOST { GpuSurfaceStatus.DeviceLost } else { GpuSurfaceStatus.Failed }
      }
      frame.ReadySemaphore = semaphore
      frame.ReadyHandle = dependency
      accepted = true
      return GpuSurfaceStatus.Success
    } finally {
      if !accepted {
        dependency?.Dispose()
        if semaphore != VkSemaphore.Null {
          let destroy = dispatch.vkDestroySemaphore
          destroy(Runtime.Runtime.Device, semaphore, nil)
        }
      }
    }
  }

  private func PollReady(frame GpuSurfaceFrameLease) VkResult {
    if frame.Ready { return VkConstants.VK_SUCCESS }
    if frame.Sync.Kind == GpuSurfaceSyncKind.SyncFd {
      let result = ExternalNativeHandle.PollReady(frame.ReadyHandle!!)
      if result == VkConstants.VK_SUCCESS {
        frame.ReadyHandle!!.Dispose()
        frame.ReadyHandle = nil
      }
      return result
    }
    var value uint64
    let counter = Runtime.Runtime.Dispatch.vkGetSemaphoreCounterValue
    let result = counter(Runtime.Runtime.Device, frame.ReadySemaphore, &value)
    let targetValue = unchecked(uint64(frame.Sync.Value))
    if result == VkConstants.VK_SUCCESS && value >= targetValue {
      frame.ReadyHandle?.Dispose()
      frame.ReadyHandle = nil
    }
    return if result != VkConstants.VK_SUCCESS { result } else if value >= targetValue {
      VkConstants.VK_SUCCESS
    } else { VkConstants.VK_NOT_READY }
  }

  private func CreateReleaseCommandPool() {
    let dispatch = Runtime.Runtime.Dispatch
    var poolInfo = VkCommandPoolCreateInfo{ sType: VkConstants.VK_STRUCTURE_TYPE_COMMAND_POOL_CREATE_INFO,
      flags: uint32(VkConstants.VK_COMMAND_POOL_CREATE_RESET_COMMAND_BUFFER_BIT), queueFamilyIndex: Runtime.Runtime.GraphicsFamilyIndex }
    let create = dispatch.vkCreateCommandPool
    var createdPool VkCommandPool
    let result = create(Runtime.Runtime.Device, &poolInfo, nil, &createdPool)
    commandPool = createdPool
    if result != VkConstants.VK_SUCCESS {
      throw InvalidOperationException("GPU surface release command pool creation failed")
    }
  }

  private func EnsureReleaseCommand(index int32) VkCommandBuffer {
    if releaseCommands[index] != VkCommandBuffer.Null { return releaseCommands[index] }
    var allocation = VkCommandBufferAllocateInfo{ sType: VkConstants.VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO,
      commandPool: commandPool, level: VkConstants.VK_COMMAND_BUFFER_LEVEL_PRIMARY, commandBufferCount: 1u }
    var created VkCommandBuffer
    let allocate = Runtime.Runtime.Dispatch.vkAllocateCommandBuffers
    CheckRelease(allocate(Runtime.Runtime.Device, &allocation, &created))
    releaseCommands[index] = created
    return created
  }

  private func EnsureReleaseMailbox(index int32) VulkanQueueMailbox {
    if let existing = releaseMailboxes[index] { return existing }
    let created = VulkanQueueMailbox(nil)
    releaseMailboxes[index] = created
    return created
  }

  private func DestroyReleaseCommands() {
    if commandPool == VkCommandPool.Null { return }
    let destroy = Runtime.Runtime.Dispatch.vkDestroyCommandPool
    destroy(Runtime.Runtime.Device, commandPool, nil)
    commandPool = VkCommandPool.Null
    Array.Clear(releaseCommands, 0, releaseCommands.Length)
    Array.Clear(releaseMailboxes, 0, releaseMailboxes.Length)
  }

  private func RecordRelease(index int32, frame GpuSurfaceFrameLease) VkCommandBuffer {
    let dispatch = Runtime.Runtime.Dispatch
    let command = EnsureReleaseCommand(index)
    let reset = dispatch.vkResetCommandBuffer
    CheckRelease(reset(command, 0u))
    var beginInfo = VkCommandBufferBeginInfo{ sType: VkConstants.VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO,
      flags: uint32(VkConstants.VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT) }
    let begin = dispatch.vkBeginCommandBuffer
    CheckRelease(begin(command, &beginInfo))
    RecordOwnership(command, dispatch, frame, Runtime.Runtime.GraphicsFamilyIndex, false)
    let end = dispatch.vkEndCommandBuffer
    CheckRelease(end(command))
    return command
  }

  private func CheckRelease(result VkResult) {
    if result != VkConstants.VK_SUCCESS {
      throw System.Runtime.InteropServices.ExternalException("GPU surface release recording failed", int32(result))
    }
  }

  shared {
    internal func RecordOwnership(command VkCommandBuffer, dispatch VkDeviceDispatch,
      frame GpuSurfaceFrameLease, family uint32, acquire bool) {
      let externalFamily = if frame.Texture.Native.IsAndroidHardwareBuffer {
        VkExternalConstants.QueueFamilyForeign
      } else { unchecked(uint32(frame.Sync.QueueFamily)) }
      var barrier = VkImageMemoryBarrier2{
        sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER_2,
        srcStageMask: if acquire { 0uL } else { VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT },
        srcAccessMask: if acquire { 0uL } else { VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT },
        dstStageMask: if acquire { VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT } else { 0uL },
        dstAccessMask: if acquire { VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT } else { 0uL },
        oldLayout: if acquire { frame.Sync.ImageLayout } else { VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL },
        newLayout: if acquire { VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL } else { frame.Sync.ImageLayout },
        srcQueueFamilyIndex: if acquire { externalFamily } else { family },
        dstQueueFamilyIndex: if acquire { family } else { externalFamily },
        image: frame.Texture.Native.Image, subresourceRange: VulkanTransitions.ColorSubresourceRange(),
      }
      var dependency = VkDependencyInfo{ sType: VkConstants.VK_STRUCTURE_TYPE_DEPENDENCY_INFO,
        imageMemoryBarrierCount: 1u, pImageMemoryBarriers: &barrier }
      let record = dispatch.vkCmdPipelineBarrier2
      record(command, &dependency)
    }
  }

  private func ReleaseFrame(index int32, frame GpuSurfaceFrameLease) bool {
    if frame.Acquired {
      let mailbox = EnsureReleaseMailbox(index)
      if !frame.ReleaseQueued {
        if Runtime.Runtime.PollGraphicsSubmission(frame.LastUse) == VkConstants.VK_NOT_READY { return false }
        let command = RecordRelease(index, frame)
        mailbox.PrepareSubmit(command, VkSemaphore.Null, VkSemaphore.Null)
        if !mailbox.BeginSubmit() { throw InvalidOperationException("GPU surface release mailbox is not idle") }
        if !Runtime.Runtime.EnqueueGraphicsSubmission(mailbox, (serial uint64) -> { frame.ReleaseSerial = serial }) {
          mailbox.CancelSubmit()
          return false
        }
        frame.ReleaseQueued = true
        return false
      }
      if !mailbox.TakeSubmitCompletion(out var submitted) { return false }
      if submitted != VkConstants.VK_SUCCESS {
        Runtime.Runtime.MarkDeviceLost()
        return false
      }
      if Runtime.Runtime.PollGraphicsSubmission(frame.ReleaseSerial) != VkConstants.VK_SUCCESS { return false }
      mailbox.ResetSubmitCompletion()
    }
    FinishFrame(index, frame, if frame.Sampled { GpuSurfaceFrameStatus.Released } else { GpuSurfaceFrameStatus.Dropped })
    return true
  }

  private func FinishFrame(index int32, frame GpuSurfaceFrameLease, status GpuSurfaceFrameStatus) {
    if frame.Terminal { return }
    Runtime.Runtime.ImageResources.ReleaseExternalFrame()
    frame.Terminal = true
    let dependency = if !frame.Ready { frame.ReadyHandle } else { nil }
    if dependency == nil { frame.ReadyHandle?.Dispose() }
    frame.ReadyHandle = nil
    frames[index] = nil
    if frame.ReadySemaphore != VkSemaphore.Null {
      let destroy = Runtime.Runtime.Dispatch.vkDestroySemaphore
      destroy(Runtime.Runtime.Device, frame.ReadySemaphore, nil)
      frame.ReadySemaphore = VkSemaphore.Null
    }
    frame.Texture.Native.Busy = false
    if frame.Texture.Native.Closed { frame.Texture.Native.Dispose() }
    try {
      frame.Released(GpuSurfaceFrameRelease(status, dependency, if dependency != nil { frame.Sync.Value } else { 0L }))
    } catch (error Exception) { callbackError ??= error }
  }

  private func CloseFrames(status GpuSurfaceStatus) {
    var lost = status == GpuSurfaceStatus.DeviceLost || Runtime.Runtime.DeviceLost
    if lost { Runtime.Runtime.QuiesceQueueAfterDeviceLoss() }
    if !lost {
      let serial = Runtime.Runtime.QueueWorker.LastEnqueuedGraphicsSubmissionSerial
      if serial != 0uL { CheckRelease(Runtime.Runtime.WaitGraphicsSubmission(serial, uint64.MaxValue)) }
      VulkanDeviceRecoveryCoordinator.ServiceExternalImageCompletions()
    }
    Runtime.Runtime.ImageResources.RemoveExternalSession(this, lost)
    for index in 0 ... FrameCapacity {
      guard let frame = frames[index] else { continue }
      if !lost && frame.Acquired {
        while !ReleaseFrame(index, frame) {
          if Runtime.Runtime.DeviceLost {
            lost = true
            Runtime.Runtime.QuiesceQueueAfterDeviceLoss()
            FinishFrame(index, frame, GpuSurfaceFrameStatus.DeviceLost)
            break
          }
          Thread.Yield()
        }
      } else {
        FinishFrame(index, frame, if lost { GpuSurfaceFrameStatus.DeviceLost } else { GpuSurfaceFrameStatus.Closed })
      }
    }
  }
}
