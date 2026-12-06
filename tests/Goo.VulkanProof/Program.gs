package Goo.VulkanProof

import System
import Goo

internal unsafe func RunVulkanProof() int32 {
  if OperatingSystem.IsMacOS() {
    VulkanExternalImageProof.RunMetal()
    return 0
  }
  if OperatingSystem.IsWindows() {
    VulkanExternalImageProof.RunD3D11()
    return 0
  }
  let previousDiagnostics = VulkanDiagnostics.Enabled
  VulkanDiagnostics.Enabled = true
  try {
    RunDeferredTextRangeReadback()
    RunProductionTextReadback(false)
    RunProductionTextReadback(true)
    RunProductionTextPaintReadback()
    RunProductionImageReadback()
    RunGradientAndEncodedPresentationReadback()
    VulkanExternalImageProof.Run()
    VulkanExternalImageProof.Run(true)
  } finally {
    VulkanDiagnostics.Enabled = previousDiagnostics
  }
  return 0
}
