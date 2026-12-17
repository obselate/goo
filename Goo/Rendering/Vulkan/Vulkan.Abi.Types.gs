package Goo

import System
import System.Runtime.InteropServices

internal type VkAccessFlagBits2 = uint64
internal type VkFlags64 = uint64
internal type VkAccessFlags2 = VkFlags64
internal type VkAttachmentLoadOp = int32
internal type VkAttachmentStoreOp = int32
internal type VkBlendFactor = int32
internal type VkBlendOp = int32
internal type VkBool32 = uint32
internal type VkBorderColor = int32
internal type VkFlags = uint32
internal type VkBufferCreateFlags = VkFlags
internal type VkBufferUsageFlagBits = int32
internal type VkBufferUsageFlags = VkFlags
internal type VkBufferViewCreateFlags = VkFlags
internal type VkColorComponentFlagBits = int32
internal type VkColorComponentFlags = VkFlags
internal type VkColorSpaceKHR = int32
internal type VkCommandBufferLevel = int32
internal type VkCommandBufferResetFlags = VkFlags
internal type VkCommandBufferUsageFlagBits = int32
internal type VkCommandBufferUsageFlags = VkFlags
internal type VkCommandPoolCreateFlagBits = int32
internal type VkCommandPoolCreateFlags = VkFlags
internal type VkCompareOp = int32
internal type VkComponentSwizzle = int32
internal type VkCompositeAlphaFlagBitsKHR = int32
internal type VkCompositeAlphaFlagsKHR = VkFlags
internal type VkCullModeFlagBits = int32
internal type VkCullModeFlags = VkFlags
internal type VkDebugUtilsMessageSeverityFlagBitsEXT = int32
internal type VkDebugUtilsMessageSeverityFlagsEXT = VkFlags
internal type VkDebugUtilsMessageTypeFlagBitsEXT = int32
internal type VkDebugUtilsMessageTypeFlagsEXT = VkFlags
internal type VkDebugUtilsMessengerCallbackDataFlagsEXT = VkFlags
internal type VkDebugUtilsMessengerCreateFlagsEXT = VkFlags
internal type VkDependencyFlags = VkFlags
internal type VkDescriptorPoolCreateFlags = VkFlags
internal type VkDescriptorSetLayoutCreateFlags = VkFlags
internal type VkDescriptorType = int32
internal type VkDeviceCreateFlags = VkFlags
internal type VkDeviceQueueCreateFlags = VkFlags
internal type VkDeviceSize = uint64
internal type VkDirectDriverLoadingFlagsLUNARG = VkFlags
internal type VkDirectDriverLoadingModeLUNARG = int32
internal type VkWin32SurfaceCreateFlagsKHR = VkFlags
internal type VkDynamicState = int32
internal type VkFenceCreateFlags = VkFlags
internal type VkFilter = int32
internal type VkFormat = int32
internal type VkFormatFeatureFlagBits = int32
internal type VkFormatFeatureFlags = VkFlags
internal type VkFrontFace = int32
internal type VkImageAspectFlagBits = int32
internal type VkImageAspectFlags = VkFlags
internal type VkImageCreateFlags = VkFlags
internal type VkImageLayout = int32
internal type VkImageTiling = int32
internal type VkImageType = int32
internal type VkImageUsageFlagBits = int32
internal type VkImageUsageFlags = VkFlags
internal type VkImageViewCreateFlags = VkFlags
internal type VkImageViewType = int32
internal type VkInstanceCreateFlagBits = int32
internal type VkInstanceCreateFlags = VkFlags
internal type VkInternalAllocationType = int32
internal type VkLogicOp = int32
internal type VkMemoryHeapFlags = VkFlags
internal type VkMemoryMapFlags = VkFlags
internal type VkMemoryPropertyFlagBits = int32
internal type VkMemoryPropertyFlags = VkFlags
internal type VkObjectType = int32
internal type VkPhysicalDeviceType = int32
internal type VkPipelineBindPoint = int32
internal type VkPipelineCacheCreateFlags = VkFlags
internal type VkPipelineColorBlendStateCreateFlags = VkFlags
internal type VkPipelineCreateFlags = VkFlags
internal type VkPipelineDepthStencilStateCreateFlags = VkFlags
internal type VkPipelineDynamicStateCreateFlags = VkFlags
internal type VkPipelineInputAssemblyStateCreateFlags = VkFlags
internal type VkPipelineLayoutCreateFlags = VkFlags
internal type VkPipelineMultisampleStateCreateFlags = VkFlags
internal type VkPipelineRasterizationStateCreateFlags = VkFlags
internal type VkPipelineShaderStageCreateFlags = VkFlags
internal type VkPipelineStageFlagBits2 = uint64
internal type VkPipelineStageFlags2 = VkFlags64
internal type VkPipelineTessellationStateCreateFlags = VkFlags
internal type VkPipelineVertexInputStateCreateFlags = VkFlags
internal type VkPipelineViewportStateCreateFlags = VkFlags
internal type VkPolygonMode = int32
internal type VkPresentModeKHR = int32
internal type VkPrimitiveTopology = int32
internal type VkQueryControlFlags = VkFlags
internal type VkQueryPipelineStatisticFlags = VkFlags
internal type VkQueryPoolCreateFlags = VkFlags
internal type VkQueryResultFlagBits = int32
internal type VkQueryResultFlags = VkFlags
internal type VkQueryType = int32
internal type VkQueueFlagBits = int32
internal type VkQueueFlags = VkFlags
internal type VkRenderingFlags = VkFlags
internal type VkResolveModeFlagBits = int32
internal type VkResult = int32
internal type VkSampleCountFlagBits = int32
internal type VkSampleCountFlags = VkFlags
internal type VkSampleMask = uint32
internal type VkSamplerAddressMode = int32
internal type VkSamplerCreateFlags = VkFlags
internal type VkSamplerMipmapMode = int32
internal type VkSemaphoreCreateFlags = VkFlags
internal type VkSemaphoreType = int32
internal type VkSemaphoreWaitFlags = VkFlags
internal type VkShaderModuleCreateFlags = VkFlags
internal type VkShaderStageFlagBits = int32
internal type VkShaderStageFlags = VkFlags
internal type VkSharingMode = int32
internal type VkStencilOp = int32
internal type VkStructureType = int32
internal type VkSubmitFlags = VkFlags
internal type VkSurfaceTransformFlagBitsKHR = int32
internal type VkSurfaceTransformFlagsKHR = VkFlags
internal type VkSwapchainCreateFlagsKHR = VkFlags
internal type VkSystemAllocationScope = int32
internal type VkVertexInputRate = int32


@StructLayout(LayoutKind.Sequential)
internal data struct VkBuffer(Raw uint64) {
  internal prop IsNull bool { get -> Raw == 0uL }
  shared { internal let Null VkBuffer = VkBuffer(0uL) }
}
internal func operator explicit(value VkBuffer) uint64 -> value.Raw

@StructLayout(LayoutKind.Sequential)
internal data struct VkBufferView(Raw uint64) {
  internal prop IsNull bool { get -> Raw == 0uL }
  shared { internal let Null VkBufferView = VkBufferView(0uL) }
}
internal func operator explicit(value VkBufferView) uint64 -> value.Raw

@StructLayout(LayoutKind.Sequential)
internal data struct VkCommandBuffer(Raw nint) {
  internal prop IsNull bool { get -> Raw == nint(0) }
  shared { internal let Null VkCommandBuffer = VkCommandBuffer(nint(0)) }
}
internal func operator explicit(value VkCommandBuffer) nint -> value.Raw
internal func operator explicit(value VkCommandBuffer) uint64 -> uint64(value.Raw)

@StructLayout(LayoutKind.Sequential)
internal data struct VkCommandPool(Raw uint64) {
  internal prop IsNull bool { get -> Raw == 0uL }
  shared { internal let Null VkCommandPool = VkCommandPool(0uL) }
}
internal func operator explicit(value VkCommandPool) uint64 -> value.Raw

@StructLayout(LayoutKind.Sequential)
internal data struct VkDebugUtilsMessengerEXT(Raw uint64) {
  internal prop IsNull bool { get -> Raw == 0uL }
  shared { internal let Null VkDebugUtilsMessengerEXT = VkDebugUtilsMessengerEXT(0uL) }
}
internal func operator explicit(value VkDebugUtilsMessengerEXT) uint64 -> value.Raw

@StructLayout(LayoutKind.Sequential)
internal data struct VkDescriptorPool(Raw uint64) {
  internal prop IsNull bool { get -> Raw == 0uL }
  shared { internal let Null VkDescriptorPool = VkDescriptorPool(0uL) }
}
internal func operator explicit(value VkDescriptorPool) uint64 -> value.Raw

@StructLayout(LayoutKind.Sequential)
internal data struct VkDescriptorSet(Raw uint64) {
  internal prop IsNull bool { get -> Raw == 0uL }
  shared { internal let Null VkDescriptorSet = VkDescriptorSet(0uL) }
}
internal func operator explicit(value VkDescriptorSet) uint64 -> value.Raw

@StructLayout(LayoutKind.Sequential)
internal data struct VkDescriptorSetLayout(Raw uint64) {
  internal prop IsNull bool { get -> Raw == 0uL }
  shared { internal let Null VkDescriptorSetLayout = VkDescriptorSetLayout(0uL) }
}
internal func operator explicit(value VkDescriptorSetLayout) uint64 -> value.Raw

@StructLayout(LayoutKind.Sequential)
internal data struct VkDevice(Raw nint) {
  internal prop IsNull bool { get -> Raw == nint(0) }
  shared { internal let Null VkDevice = VkDevice(nint(0)) }
}
internal func operator explicit(value VkDevice) nint -> value.Raw
internal func operator explicit(value VkDevice) uint64 -> uint64(value.Raw)

@StructLayout(LayoutKind.Sequential)
internal data struct VkDeviceMemory(Raw uint64) {
  internal prop IsNull bool { get -> Raw == 0uL }
  shared { internal let Null VkDeviceMemory = VkDeviceMemory(0uL) }
}
internal func operator explicit(value VkDeviceMemory) uint64 -> value.Raw

@StructLayout(LayoutKind.Sequential)
internal data struct VkFence(Raw uint64) {
  internal prop IsNull bool { get -> Raw == 0uL }
  shared { internal let Null VkFence = VkFence(0uL) }
}
internal func operator explicit(value VkFence) uint64 -> value.Raw

@StructLayout(LayoutKind.Sequential)
internal data struct VkImage(Raw uint64) {
  internal prop IsNull bool { get -> Raw == 0uL }
  shared { internal let Null VkImage = VkImage(0uL) }
}
internal func operator explicit(value VkImage) uint64 -> value.Raw

@StructLayout(LayoutKind.Sequential)
internal data struct VkImageView(Raw uint64) {
  internal prop IsNull bool { get -> Raw == 0uL }
  shared { internal let Null VkImageView = VkImageView(0uL) }
}
internal func operator explicit(value VkImageView) uint64 -> value.Raw

@StructLayout(LayoutKind.Sequential)
internal data struct VkInstance(Raw nint) {
  internal prop IsNull bool { get -> Raw == nint(0) }
  shared { internal let Null VkInstance = VkInstance(nint(0)) }
}
internal func operator explicit(value VkInstance) nint -> value.Raw
internal func operator explicit(value VkInstance) uint64 -> uint64(value.Raw)

@StructLayout(LayoutKind.Sequential)
internal data struct VkPhysicalDevice(Raw nint) {
  internal prop IsNull bool { get -> Raw == nint(0) }
  shared { internal let Null VkPhysicalDevice = VkPhysicalDevice(nint(0)) }
}
internal func operator explicit(value VkPhysicalDevice) nint -> value.Raw
internal func operator explicit(value VkPhysicalDevice) uint64 -> uint64(value.Raw)

@StructLayout(LayoutKind.Sequential)
internal data struct VkPipeline(Raw uint64) {
  internal prop IsNull bool { get -> Raw == 0uL }
  shared { internal let Null VkPipeline = VkPipeline(0uL) }
}
internal func operator explicit(value VkPipeline) uint64 -> value.Raw

@StructLayout(LayoutKind.Sequential)
internal data struct VkPipelineCache(Raw uint64) {
  internal prop IsNull bool { get -> Raw == 0uL }
  shared { internal let Null VkPipelineCache = VkPipelineCache(0uL) }
}
internal func operator explicit(value VkPipelineCache) uint64 -> value.Raw

@StructLayout(LayoutKind.Sequential)
internal data struct VkPipelineLayout(Raw uint64) {
  internal prop IsNull bool { get -> Raw == 0uL }
  shared { internal let Null VkPipelineLayout = VkPipelineLayout(0uL) }
}
internal func operator explicit(value VkPipelineLayout) uint64 -> value.Raw

@StructLayout(LayoutKind.Sequential)
internal data struct VkQueryPool(Raw uint64) {
  internal prop IsNull bool { get -> Raw == 0uL }
  shared { internal let Null VkQueryPool = VkQueryPool(0uL) }
}
internal func operator explicit(value VkQueryPool) uint64 -> value.Raw

@StructLayout(LayoutKind.Sequential)
internal data struct VkQueue(Raw nint) {
  internal prop IsNull bool { get -> Raw == nint(0) }
  shared { internal let Null VkQueue = VkQueue(nint(0)) }
}
internal func operator explicit(value VkQueue) nint -> value.Raw
internal func operator explicit(value VkQueue) uint64 -> uint64(value.Raw)

@StructLayout(LayoutKind.Sequential)
internal data struct VkRenderPass(Raw uint64) {
  internal prop IsNull bool { get -> Raw == 0uL }
  shared { internal let Null VkRenderPass = VkRenderPass(0uL) }
}
internal func operator explicit(value VkRenderPass) uint64 -> value.Raw

@StructLayout(LayoutKind.Sequential)
internal data struct VkSampler(Raw uint64) {
  internal prop IsNull bool { get -> Raw == 0uL }
  shared { internal let Null VkSampler = VkSampler(0uL) }
}
internal func operator explicit(value VkSampler) uint64 -> value.Raw

@StructLayout(LayoutKind.Sequential)
internal data struct VkSemaphore(Raw uint64) {
  internal prop IsNull bool { get -> Raw == 0uL }
  shared { internal let Null VkSemaphore = VkSemaphore(0uL) }
}
internal func operator explicit(value VkSemaphore) uint64 -> value.Raw

@StructLayout(LayoutKind.Sequential)
internal data struct VkShaderModule(Raw uint64) {
  internal prop IsNull bool { get -> Raw == 0uL }
  shared { internal let Null VkShaderModule = VkShaderModule(0uL) }
}
internal func operator explicit(value VkShaderModule) uint64 -> value.Raw

@StructLayout(LayoutKind.Sequential)
internal data struct VkSurfaceKHR(Raw uint64) {
  internal prop IsNull bool { get -> Raw == 0uL }
  shared { internal let Null VkSurfaceKHR = VkSurfaceKHR(0uL) }
}
internal func operator explicit(value VkSurfaceKHR) uint64 -> value.Raw

@StructLayout(LayoutKind.Sequential)
internal data struct VkSwapchainKHR(Raw uint64) {
  internal prop IsNull bool { get -> Raw == 0uL }
  shared { internal let Null VkSwapchainKHR = VkSwapchainKHR(0uL) }
}
internal func operator explicit(value VkSwapchainKHR) uint64 -> value.Raw
