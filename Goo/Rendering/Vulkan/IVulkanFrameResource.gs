package Goo

import System

internal interface IVulkanFrameResource : IDisposable {
  func CollectFrameResource(completedSerial uint64);
  func DisposeAfterDeviceLoss();
}
