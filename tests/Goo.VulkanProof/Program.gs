package Goo.VulkanProof

import System
import Goo

internal unsafe func RunVulkanProof() int32 {
  if Environment.GetEnvironmentVariable("GOO_VK_EXTERNAL_METAL") == "1" {
    VulkanExternalImageProof.RunMetal()
    return 0
  }
  if Environment.GetEnvironmentVariable("GOO_VK_EXTERNAL_IMAGE") == "1" {
    VulkanExternalImageProof.Run()
    return 0
  }
  if Environment.GetEnvironmentVariable("GOO_VK_DMA_BUF") == "1" {
    VulkanExternalImageProof.Run(true)
    return 0
  }
  if Environment.GetEnvironmentVariable("GOO_VK_EXTERNAL_D3D11") == "1" {
    VulkanExternalImageProof.RunD3D11()
    return 0
  }
  if Environment.GetEnvironmentVariable("GOO_VK_TEXT_E2E") == "1" {
    RunVulkanTextE2E()
    return 0
  }
  if Environment.GetEnvironmentVariable("GOO_VK_TEXT_PAINT_E2E") == "1" {
    VulkanTextPaintE2E().Run()
    return 0
  }
  if Environment.GetEnvironmentVariable("GOO_VK_IMAGE_READBACK") == "1" {
    RunProductionImageReadback()
    RunLongGradientReadback()
    RunEncodedPresentationReadback()
    VulkanExternalImageProof.Run()
    VulkanExternalImageProof.Run(true)
    return 0
  }
  if Environment.GetEnvironmentVariable("GOO_VK_TEXT_EFFECT_READBACK") == "1" {
    Environment.SetEnvironmentVariable("GOO_VK_DIAGNOSTICS", "1")
    RunDeferredTextRangeReadback()
    RunProductionTextReadback(false)
    RunProductionTextReadback(true)
    return 0
  }
  if Environment.GetEnvironmentVariable("GOO_VK_TEXT_PAINT_READBACK") == "1" {
    RunProductionTextPaintReadback()
    return 0
  }
  RunProductionImageReadback()
  return 0
}
