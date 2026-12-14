package Goo.VulkanTests

import System
import Goo

internal unsafe func RunVulkanVerification() int32 {
  if OperatingSystem.IsMacOS() {
    VulkanExternalImageTests.RunMetal()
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
    VulkanExternalImageTests.Run()
    VulkanExternalImageTests.Run(true)
  } finally {
    VulkanDiagnostics.Enabled = previousDiagnostics
  }
  return 0
}
