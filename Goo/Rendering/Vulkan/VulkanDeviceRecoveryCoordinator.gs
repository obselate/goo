package Goo

import System
import System.Diagnostics

internal sealed class VulkanTerminalFailure(error Exception, sharedRuntime bool) {
  internal prop Error Exception { get -> error }
  internal prop SharedRuntime bool { get -> sharedRuntime }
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
  private const InitialTargetCapacity int32 = 8
  private const LossWindowSeconds int32 = 30

  shared {
    private var targets([]IVulkanRecoveryParticipant?)? = nil
    private var targetCount int32
    private var recoveryInProgress bool
    private var sharedFailure VulkanTerminalFailure?
    private var previousLoss int64
    private var lastLoss int64

    internal prop PendingFailure VulkanTerminalFailure? {
      get -> sharedFailure?.Reported == false ? sharedFailure : nil
    }

    internal func ResetForTest() {
      sharedFailure = nil
      previousLoss = 0L
      lastLoss = 0L
      VulkanSharedRuntime.ClearTerminalFailureForTest()
    }

    private func ReportSharedFailure(result VkResult, error InvalidOperationException) VulkanTerminalFailure {
      if let existing = sharedFailure { return existing }
      let failure = VulkanTerminalFailure(error, true)
      sharedFailure = failure
      VulkanSharedRuntime.MarkGlobalTerminalFailure(result)
      return failure
    }

    internal prop Count int32{
      get -> targetCount
    }

    internal func Register(target IVulkanRecoveryParticipant) {
      if Object.ReferenceEquals(target, nil) {
        throw ArgumentNullException("target")
      }
      if targets == nil {
        targets = [InitialTargetCapacity]IVulkanRecoveryParticipant?
      }
      guard let initialStorage = targets else {
        throw InvalidOperationException("Vulkan live target storage is unavailable")
      }
      var storage = initialStorage
      var index int32 = 0
      while index < targetCount {
        if Object.ReferenceEquals(storage[index], target) {
          return
        }
        index = index + 1
      }
      if targetCount >= storage.Length {
        if storage.Length <= 0 || storage.Length > Int32.MaxValue / 2 {
          throw InvalidOperationException("Vulkan live target capacity overflow")
        }
        let expanded = [storage.Length * 2]IVulkanRecoveryParticipant?
        Array.Copy(storage, expanded, targetCount)
        targets = expanded
        storage = expanded
      }
      storage[targetCount] = target
      targetCount = targetCount + 1
    }

    internal func Unregister(target IVulkanRecoveryParticipant) {
      guard let storage = targets else {
        return
      }
      var index int32 = 0
      while index < targetCount {
        if Object.ReferenceEquals(storage[index], target) {
          var readIndex = index + 1
          while readIndex < targetCount {
            storage[readIndex - 1] = storage[readIndex]
            readIndex = readIndex + 1
          }
          targetCount = targetCount - 1
          storage[targetCount] = nil
          return
        }
        index = index + 1
      }
    }

    internal func ServiceQueueCompletions(excluding IVulkanRecoveryParticipant?) {
      guard let storage = targets else {
        return
      }
      var index int32 = 0
      while index < targetCount {
        if let target = storage[index] {
          if !Object.ReferenceEquals(target, excluding) {
            target.ServiceRecoveryQueueCompletion()
          }
        }
        index = index + 1
      }
    }

    internal func ServiceExternalImageCompletions() {
      guard let storage = targets else { return }
      for index in 0 ... targetCount {
        if let target = storage[index] { target.ServiceExternalImageCompletion() }
      }
    }

    internal func Recover(result VkResult) VulkanTerminalFailure? {
      if let failure = sharedFailure { return failure }
      if recoveryInProgress || targetCount == 0 {
        return ReportSharedFailure(result, InvalidOperationException("Vulkan device recovery failed"))
      }
      let storage = targets!!
      let first = storage[0]!!
      var index = 0
      var hasDesktopHost bool
      while index < targetCount {
        if let target = storage[index] {
          if !target.DrainStartupForRecovery() { return nil }
          hasDesktopHost = hasDesktopHost || (target as VulkanWindowTarget?)?.HasDesktopHost == true
        }
        index++
      }
      recoveryInProgress = true
      try {
        guard let oldRuntime = first.RecoveryRuntime() else {
          throw InvalidOperationException("Vulkan shared runtime is unavailable during recovery")
        }
        oldRuntime.Runtime.MarkDeviceLost()
        if VulkanStillImage.UploadPending {
          recoveryInProgress = false
          return nil
        }
        oldRuntime.Runtime.QuiesceQueueAfterDeviceLoss()
        if hasDesktopHost && RendererSelection.Resolve() == RendererPreference.Automatic
          && !VulkanDrivers.ExplicitlyConfigured && SdlHost.SupportsBuiltinSoftwarePresentation() {
          let now = Stopwatch.GetTimestamp()
          if previousLoss != 0L && now - previousLoss < int64(LossWindowSeconds) * Stopwatch.Frequency {
            throw InvalidOperationException("Vulkan device lost three times within 30 seconds")
          }
          previousLoss = lastLoss
          lastLoss = now
        }
        index = 0
        while index < targetCount {
          if let target = storage[index] {
            target.AbandonForDeviceRecovery()
          }
          index = index + 1
        }
        VulkanSharedRuntime.DiscardAfterDeviceLoss()
        first.RebuildAfterDeviceRecovery()
        index = 0
        while index < targetCount {
          if let target = storage[index] {
            if !Object.ReferenceEquals(target, first) {
              target.RebuildAfterDeviceRecovery()
            }
          }
          index = index + 1
        }
        if let failure = sharedFailure { throw failure.Error }
        index = 0
        while index < targetCount {
          if let target = storage[index] {
            target.FinishDeviceRecovery()
          }
          index = index + 1
        }
        first.RecordDeviceRecovery(result, oldRuntime.Runtime.Generation, targetCount)
        recoveryInProgress = false
        return nil
      } catch (error Exception) {
        first.RecordDeviceRecoveryFailure(result)
        VulkanSharedRuntime.QuiescePublishedQueueAfterDeviceLoss()
        index = 0
        while index < targetCount {
          if let target = storage[index] {
            target.CleanupFailedDeviceRecovery()
          }
          index = index + 1
        }
        try { VulkanSharedRuntime.DiscardAfterDeviceLoss() } catch (cleanup Exception) { }
        recoveryInProgress = false
        let failure = ReportSharedFailure(result,
          InvalidOperationException("Vulkan device recovery failed: " + error.Message, error))
        index = 0
        while index < targetCount {
          if let target = storage[index] {
            target.MarkRecoveryTerminal(failure)
          }
          index = index + 1
        }
        return failure
      }
    }
  }
}
