package Goo

import System

internal unsafe partial class VulkanWindowTarget {
  private var submissionWake VulkanSubmissionWake?

  // True while the next frame's slot still runs on the GPU and a completion wake is armed (macOS only):
  // the scheduler then waits for that wake instead of attempting the frame and retrying a refresh
  // interval later, which left the GPU idle for up to an interval per frame.
  internal func FrameSlotPending() bool {
    if !OperatingSystem.IsMacOS() || disposed || frameBegun || queueStage != QueueStageIdle {
      return false
    }
    guard let slot = frameSlots.Current, let activeRuntime = runtime else {
      return false
    }
    if !slot.InFlight {
      return false
    }
    let serial = slot.GlobalSubmissionSerial
    if activeRuntime.Runtime.PollGraphicsSubmission(serial) != VkConstants.VK_NOT_READY {
      return false
    }
    let wake = submissionWake ?? VulkanSubmissionWake(host)
    submissionWake = wake
    return activeRuntime.Runtime.QueueWorker.EnqueueSubmissionWake(wake, device, serial)
  }
}
