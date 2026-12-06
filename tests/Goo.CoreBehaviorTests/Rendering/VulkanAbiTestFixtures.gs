package Goo

import System.Threading.Tasks

internal partial class TextShaping {
  shared {
    internal func PrimaryFaceCacheCountForTests() int32 {
      lock (PrimaryFacesLock) { return PrimaryFaces.Count }
    }

    internal func PrimaryFaceCacheByteBudgetForTests() int64 -> PrimaryFaceCacheByteBudget

    internal func PrimaryFaceCacheBytesForTests() int64 {
      lock (PrimaryFacesLock) { return primaryFaceCacheBytes }
    }

    internal func FallbackPreloadForTests() Task {
      lock PrimaryFacesLock { return fallbackPreload }
    }

    internal func MeasureUncachedForTests(text string, families string, size float32, weight int32,
      italic bool, letterSpacing float32, direction int32, language string) float32 ->
      MeasureUncached(text, families, size, weight, italic, letterSpacing, direction, language)
  }
}

internal unsafe partial class VulkanImageResources {
  internal prop DescriptorSetsForTests []VkDescriptorSet { get -> descriptorSets }
}

public sealed partial class PopupWindow {
  internal prop HostedWindowForTest Window { get -> window }
}
