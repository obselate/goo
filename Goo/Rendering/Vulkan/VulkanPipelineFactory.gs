package Goo

import System
import System.Diagnostics
import System.IO
import System.IO.Compression
import System.Runtime.CompilerServices

internal func vkRng(ok bool, name string) {
  if !ok { throw ArgumentOutOfRangeException(name) }
}

internal func vkNotNull(ok bool, name string) {
  if !ok { throw ArgumentNullException(name) }
}

internal func vkReq[T class](v T?, msg string) T {
  guard let cur = v else { throw InvalidOperationException(msg) }
  return cur
}

internal func vkGrow[T](ref arr []T, keep int32, need int32, min int32 = 8) {
  if need > arr.Length { arr = GrowArray(arr, keep, need, min) }
}

internal interface IVulkanFrameResource : IDisposable {
  func CollectFrameResource(completedSerial uint64);
  func DisposeAfterDeviceLoss();
}

internal data struct VulkanResourcePolicy(
  ImageInitialResourceCapacity int32 = 16, ImageInitialLogicalCapacity int32 = 512,
  ImageStagingInitialBytes VkDeviceSize = 65536uL, ImageStagingHardBytes VkDeviceSize = 16777216uL,
  ImageUploadInitialRangeCapacity int32 = 64, ImageIdentityInitialCapacity int32 = 4096,
  OffscreenLayerInitialCapacity int32 = 16)

internal func CreateVulkanResourcePolicy(maxStorageBufferRange uint32) VulkanResourcePolicy ->
  VulkanResourcePolicy()

internal class VulkanShaderAssets {
  shared {
    internal func Read(fileName string) []uint8 {
      let asm = typeof(VulkanShaderAssets).Assembly
      using let s = asm.GetManifestResourceStream("Goo.Vulkan.Shaders." + fileName)
      if s == nil { throw FileNotFoundException("Goo Vulkan shader asset is missing", fileName) }
      using let gz = GZipStream(s, CompressionMode.Decompress)
      return BoundedInput.ReadAll(gz, 4194304, "Vulkan shader asset")
    }
  }
}

internal sealed class VulkanObjectAccounting {
  private let parent VulkanObjectAccounting?
  private let gate object
  private var live uint64
  private var allocs uint64

  internal init(nativeParent VulkanObjectAccounting?) {
    parent = nativeParent
    gate = nativeParent?.gate ?? Object()
  }

  internal prop LiveCount uint64 { get { lock gate { return live } } }
  internal prop AllocationCount uint64 { get { lock gate { return allocs } } }

  internal func Allocate() {
    lock gate {
      let max = uint64.MaxValue
      if live == max || allocs == max
        || (parent != nil && (parent.live == max || parent.allocs == max)) {
        throw OverflowException("Vulkan object accounting overflow")
      }
      live++
      allocs++
      if let p = parent {
        p.live++
        p.allocs++
      }
    }
  }

  internal func Release() {
    lock gate {
      vkCheck(live != 0uL, "Vulkan object accounting underflow")
      if let p = parent {
        vkCheck(p.live != 0uL, "Vulkan parent accounting underflow")
        p.live--
      }
      live--
    }
  }

  internal func ReleaseMany(count int32) {
    for _ in 0 ... count { vkIgnore(() -> { Release() }) }
  }
}

internal data struct VulkanCommandAllocation(Pool VkCommandPool, BufferCount int32)
internal data struct VulkanDescriptorAllocation(Pool VkDescriptorPool, SetCount uint32)
internal data struct VulkanDescriptorBindingSpec(
  DescriptorType VkDescriptorType, StageFlags VkShaderStageFlags)

private func vkTrackAcc(acc VulkanObjectAccounting?, ref tracked int32) {
  if let a = acc {
    a.Allocate()
    tracked++
  }
}

private func vkTrackCreate[H any](
  r VkResult, h H, ok bool, op string, acc VulkanObjectAccounting?, destroy Action[H]) H {
  try {
    vkCheck(r == VkConstants.VK_SUCCESS && ok, "$op failed: $r")
    acc?.Allocate()
    return h
  } catch (_ Exception) {
    if ok { vkIgnore(() -> { destroy(h) }) }
    rethrow
  }
}

private unsafe func vkStageInfo(
  stage int32, mod VkShaderModule, entry *int8,
  spec *VkSpecializationInfo) VkPipelineShaderStageCreateInfo ->
  VkPipelineShaderStageCreateInfo{
    sType: VkConstants.VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO,
    stage: stage, module: mod, pName: entry, pSpecializationInfo: spec,
  }

private func vkBlendAtt(blend bool, mask uint32) VkPipelineColorBlendAttachmentState ->
  VkPipelineColorBlendAttachmentState{
    blendEnable: blend ? VkConstants.VK_TRUE : VkConstants.VK_FALSE,
    srcColorBlendFactor: VkConstants.VK_BLEND_FACTOR_ONE,
    dstColorBlendFactor: VkConstants.VK_BLEND_FACTOR_ONE_MINUS_SRC_ALPHA,
    colorBlendOp: VkConstants.VK_BLEND_OP_ADD, srcAlphaBlendFactor: VkConstants.VK_BLEND_FACTOR_ONE,
    dstAlphaBlendFactor: VkConstants.VK_BLEND_FACTOR_ONE_MINUS_SRC_ALPHA,
    alphaBlendOp: VkConstants.VK_BLEND_OP_ADD, colorWriteMask: mask,
  }

internal unsafe class VulkanCommandFactory {
  shared {
    internal func CreatePoolAndAllocate(
      dev VkDevice, vk VkDeviceDispatch, acc VulkanObjectAccounting?,
      family uint32, flags VkCommandPoolCreateFlags, level VkCommandBufferLevel,
      count uint32, bufs *VkCommandBuffer) VulkanCommandAllocation {
      vkNotNull(bufs != nil, "commandBuffers")
      vkRng(count != 0u && count <= uint32(Int32.MaxValue), "count")
      let n = int32(count)
      for i in 0 ... n { bufs[i] = VkCommandBuffer.Null }
      var pool = VkCommandPool.Null
      var tracked = 0
      var pi = VkCommandPoolCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_COMMAND_POOL_CREATE_INFO, flags: flags, queueFamilyIndex: family,
      }
      try {
        let rPool = vk.vkCreateCommandPool(dev, &pi, nil, &pool)
        VulkanPipelineFactory.Check(rPool, pool != VkCommandPool.Null, "vkCreateCommandPool")
        vkTrackAcc(acc, ref tracked)
        var ai = VkCommandBufferAllocateInfo{
          sType: VkConstants.VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO,
          commandPool: pool, level: level, commandBufferCount: count,
        }
        VulkanPipelineFactory.Check(
          vk.vkAllocateCommandBuffers(dev, &ai, bufs), true, "vkAllocateCommandBuffers")
        for i in 0 ... n {
          vkCheck(bufs[i] != VkCommandBuffer.Null, "vkAllocateCommandBuffers returned null")
          vkTrackAcc(acc, ref tracked)
        }
        return VulkanCommandAllocation(pool, n)
      } catch (_ Exception) {
        if pool != VkCommandPool.Null { try { vk.vkDestroyCommandPool(dev, pool, nil) } catch (_ Exception) { } }
        acc?.ReleaseMany(tracked)
        for i in 0 ... n { bufs[i] = VkCommandBuffer.Null }
        rethrow
      }
    }
  }
}

internal unsafe class VulkanSynchronizationFactory {
  shared {
    internal func CreateSemaphore(
      dev VkDevice, vk VkDeviceDispatch, acc VulkanObjectAccounting?) VkSemaphore ->
      CreateSem(dev, vk, acc, nil)

    internal func CreateTimelineSemaphore(
      dev VkDevice, vk VkDeviceDispatch, acc VulkanObjectAccounting?) VkSemaphore {
      var t = VkSemaphoreTypeCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_TYPE_CREATE_INFO,
        semaphoreType: VkConstants.VK_SEMAPHORE_TYPE_TIMELINE,
      }
      return CreateSem(dev, vk, acc, *void(&t))
    }

    private func CreateSem(
      dev VkDevice, vk VkDeviceDispatch, acc VulkanObjectAccounting?, pNext *void) VkSemaphore {
      var h = VkSemaphore.Null
      var info = VkSemaphoreCreateInfo{ sType: VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_CREATE_INFO, pNext: pNext }
      let res = vk.vkCreateSemaphore(dev, &info, nil, &h)
      return vkTrackCreate(res, h, h != VkSemaphore.Null,
        "vkCreateSemaphore", acc, (x) -> { vk.vkDestroySemaphore(dev, x, nil) })
    }

    internal func CreateFence(
      dev VkDevice, vk VkDeviceDispatch, acc VulkanObjectAccounting?,
      flags VkFenceCreateFlags) VkFence {
      var h = VkFence.Null
      var info = VkFenceCreateInfo{ sType: VkConstants.VK_STRUCTURE_TYPE_FENCE_CREATE_INFO, flags: flags }
      let res = vk.vkCreateFence(dev, &info, nil, &h)
      return vkTrackCreate(res, h, h != VkFence.Null,
        "vkCreateFence", acc, (x) -> { vk.vkDestroyFence(dev, x, nil) })
    }
  }
}

internal unsafe class VulkanTransitions {
  shared {
    @MethodImpl(MethodImplOptions.AggressiveInlining)
    internal func ColorSubresourceRange(
      baseArrayLayer uint32 = 0u, layerCount uint32 = 1u,
      baseMipLevel uint32 = 0u, levelCount uint32 = 1u) VkImageSubresourceRange ->
      VkImageSubresourceRange{
        aspectMask: uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT), baseMipLevel: baseMipLevel,
        levelCount: levelCount, baseArrayLayer: baseArrayLayer, layerCount: layerCount,
      }

    @MethodImpl(MethodImplOptions.AggressiveInlining)
    internal func RecordImage(
      cmd VkCommandBuffer, fn unmanaged[Cdecl](VkCommandBuffer, *VkDependencyInfo) -> void,
      img VkImage, subrange VkImageSubresourceRange, oldL VkImageLayout, newL VkImageLayout,
      srcS VkPipelineStageFlags2, srcA VkAccessFlags2,
      dstS VkPipelineStageFlags2, dstA VkAccessFlags2) {
      let ign = VkConstants.VK_QUEUE_FAMILY_IGNORED
      var b = VkImageMemoryBarrier2{
        sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER_2, srcStageMask: srcS, srcAccessMask: srcA,
        dstStageMask: dstS, dstAccessMask: dstA, oldLayout: oldL, newLayout: newL,
        srcQueueFamilyIndex: ign, dstQueueFamilyIndex: ign, image: img, subresourceRange: subrange,
      }
      var dep = VkDependencyInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_DEPENDENCY_INFO, imageMemoryBarrierCount: 1u, pImageMemoryBarriers: &b,
      }
      fn(cmd, &dep)
    }

    @MethodImpl(MethodImplOptions.AggressiveInlining)
    internal func RecordBuffer(
      cmd VkCommandBuffer, fn unmanaged[Cdecl](VkCommandBuffer, *VkDependencyInfo) -> void,
      buf VkBuffer, off VkDeviceSize, size VkDeviceSize,
      srcS VkPipelineStageFlags2, srcA VkAccessFlags2,
      dstS VkPipelineStageFlags2, dstA VkAccessFlags2) {
      let ign = VkConstants.VK_QUEUE_FAMILY_IGNORED
      var b = VkBufferMemoryBarrier2{
        sType: VkConstants.VK_STRUCTURE_TYPE_BUFFER_MEMORY_BARRIER_2, srcStageMask: srcS, srcAccessMask: srcA,
        dstStageMask: dstS, dstAccessMask: dstA, srcQueueFamilyIndex: ign, dstQueueFamilyIndex: ign,
        buffer: buf, offset: off, size: size,
      }
      var dep = VkDependencyInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_DEPENDENCY_INFO, bufferMemoryBarrierCount: 1u, pBufferMemoryBarriers: &b,
      }
      fn(cmd, &dep)
    }
  }
}

internal unsafe class VulkanDescriptorFactory {
  shared {
    internal func CreateSingleBindingLayout(
      dev VkDevice, vk VkDeviceDispatch, acc VulkanObjectAccounting?,
      kind VkDescriptorType, stages VkShaderStageFlags) VkDescriptorSetLayout {
      var b = VkDescriptorSetLayoutBinding{
        binding: 0u, descriptorType: kind, descriptorCount: 1u, stageFlags: stages,
      }
      return CreateLayout(dev, vk, acc, &b, 1u)
    }

    internal func CreateLayout(
      dev VkDevice, vk VkDeviceDispatch, acc VulkanObjectAccounting?,
      specs ReadOnlySpan[VulkanDescriptorBindingSpec]) VkDescriptorSetLayout {
      let n = specs.Length
      vkRng(n > 0, "specs")
      let bs *VkDescriptorSetLayoutBinding = stackalloc[n]VkDescriptorSetLayoutBinding
      for i in 0 ... n {
        bs[i] = VkDescriptorSetLayoutBinding{
          binding: uint32(i), descriptorType: specs[i].DescriptorType,
          descriptorCount: 1u, stageFlags: specs[i].StageFlags,
        }
      }
      return CreateLayout(dev, vk, acc, bs, uint32(n))
    }

    internal func CreateLayout(
      dev VkDevice, vk VkDeviceDispatch, acc VulkanObjectAccounting?,
      bindings *VkDescriptorSetLayoutBinding, count uint32) VkDescriptorSetLayout {
      vkNotNull(bindings != nil, "bindings")
      vkRng(count != 0u, "bindingCount")
      var h = VkDescriptorSetLayout.Null
      var info = VkDescriptorSetLayoutCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO,
        bindingCount: count, pBindings: bindings,
      }
      let res = vk.vkCreateDescriptorSetLayout(dev, &info, nil, &h)
      return vkTrackCreate(res, h,
        h != VkDescriptorSetLayout.Null, "vkCreateDescriptorSetLayout", acc,
        (x) -> { vk.vkDestroyDescriptorSetLayout(dev, x, nil) })
    }

    internal func CreatePoolAndAllocate(
      dev VkDevice, vk VkDeviceDispatch, acc VulkanObjectAccounting?,
      sizes *VkDescriptorPoolSize, sizeCount uint32, layouts *VkDescriptorSetLayout,
      setCount uint32, sets *VkDescriptorSet) VulkanDescriptorAllocation {
      vkNotNull(sizes != nil && layouts != nil && sets != nil, "args")
      vkRng(sizeCount != 0u && setCount != 0u && setCount <= uint32(Int32.MaxValue), "count")
      var pool = VkDescriptorPool.Null
      var tracked = 0
      var pi = VkDescriptorPoolCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO,
        maxSets: setCount, poolSizeCount: sizeCount, pPoolSizes: sizes,
      }
      try {
        let rPool = vk.vkCreateDescriptorPool(dev, &pi, nil, &pool)
        VulkanPipelineFactory.Check(rPool, pool != VkDescriptorPool.Null, "vkCreateDescriptorPool")
        vkTrackAcc(acc, ref tracked)
        var ai = VkDescriptorSetAllocateInfo{
          sType: VkConstants.VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO,
          descriptorPool: pool, descriptorSetCount: setCount, pSetLayouts: layouts,
        }
        VulkanPipelineFactory.Check(
          vk.vkAllocateDescriptorSets(dev, &ai, sets), true, "vkAllocateDescriptorSets")
        for _ in 0 ... int32(setCount) { vkTrackAcc(acc, ref tracked) }
        return VulkanDescriptorAllocation(pool, setCount)
      } catch (_ Exception) {
        if pool != VkDescriptorPool.Null { try { vk.vkDestroyDescriptorPool(dev, pool, nil) } catch (_ Exception) { } }
        acc?.ReleaseMany(tracked)
        for i in 0 ... int32(setCount) { sets[i] = VkDescriptorSet.Null }
        rethrow
      }
    }

    private func Update(
      dev VkDevice, vk VkDeviceDispatch, set VkDescriptorSet, binding uint32,
      kind VkDescriptorType, buf *VkDescriptorBufferInfo,
      img *VkDescriptorImageInfo, view *VkBufferView) {
      var w = VkWriteDescriptorSet{
        sType: VkConstants.VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET, dstSet: set, dstBinding: binding,
        descriptorCount: 1u, descriptorType: kind, pBufferInfo: buf, pImageInfo: img,
        pTexelBufferView: view,
      }
      vk.vkUpdateDescriptorSets(dev, 1u, &w, 0u, nil)
    }

    internal func WriteStorageBuffer(
      dev VkDevice, vk VkDeviceDispatch, set VkDescriptorSet,
      binding uint32, buf VkBuffer, off VkDeviceSize, len VkDeviceSize) {
      var info = VkDescriptorBufferInfo{ buffer: buf, offset: off, _range: len }
      Update(dev, vk, set, binding, VkConstants.VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, &info, nil, nil)
    }

    internal func WriteCombinedImageSampler(
      dev VkDevice, vk VkDeviceDispatch, set VkDescriptorSet, binding uint32,
      sampler VkSampler, view VkImageView, layout VkImageLayout) {
      var info = VkDescriptorImageInfo{ sampler: sampler, imageView: view, imageLayout: layout }
      Update(dev, vk, set, binding, VkConstants.VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, nil, &info, nil)
    }

    internal func WriteStorageImage(
      dev VkDevice, vk VkDeviceDispatch, set VkDescriptorSet, binding uint32,
      view VkImageView, layout VkImageLayout) {
      var info = VkDescriptorImageInfo{ imageView: view, imageLayout: layout }
      Update(dev, vk, set, binding, VkConstants.VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, nil, &info, nil)
    }

    internal func WriteUniformTexelBuffer(
      dev VkDevice, vk VkDeviceDispatch, set VkDescriptorSet, binding uint32, view VkBufferView) {
      var v = view
      Update(dev, vk, set, binding, VkConstants.VK_DESCRIPTOR_TYPE_UNIFORM_TEXEL_BUFFER, nil, nil, &v)
    }
  }
}

internal unsafe class VulkanPipelineFactory {
  shared {
    internal func Check(r VkResult, ok bool, op string) ->
      vkCheck(r == VkConstants.VK_SUCCESS && ok, "$op failed: $r")

    internal func CreateShaderModule(
      dev VkDevice, vk VkDeviceDispatch, acc VulkanObjectAccounting?,
      code []uint8, name string) VkShaderModule {
      if code.Length == 0 || (code.Length & 3) != 0 {
        throw ArgumentException("SPIR-V code must be non-empty and word-aligned", "code")
      }
      var mod = VkShaderModule.Null
      var res VkResult
      let rec = FrameRecorder.Current
      let t0 = rec != nil ? Stopwatch.GetTimestamp() : 0L
      fixed pin *uint8 = code {
        var info = VkShaderModuleCreateInfo{
          sType: VkConstants.VK_STRUCTURE_TYPE_SHADER_MODULE_CREATE_INFO,
          codeSize: nuint(code.Length), pCode: *uint32(pin),
        }
        res = vk.vkCreateShaderModule(dev, &info, nil, &mod)
      }
      if let tr = rec {
        let id = tr.NativeResource(FrameResourceKind.Shader, uint64(dev), mod.Raw)
        let bytes = uint64(code.Length)
        tr.ResourceDuration(FrameResourceKind.Shader, id, "shader.create", t0,
          bytes: bytes, device: uint64(dev), result: int32(res))
        if res == VkConstants.VK_SUCCESS && mod != VkShaderModule.Null {
          tr.Resource(FrameResourceKind.Shader, id, VulkanDiagnosticEventIds.ResourceCreate, "shader.module",
            name: name, bytes: bytes, device: uint64(dev))
        }
      }
      return vkTrackCreate(res, mod, mod != VkShaderModule.Null,
        "vkCreateShaderModule($name)", acc, (m) -> {
          var copy = m
          vkDestroyTraced(dev, FrameResourceKind.Shader, "shader.destroy", nil, ref copy,
            VkShaderModule.Null, copy.Raw, (x) -> { vk.vkDestroyShaderModule(dev, x, nil) })
        })
    }

    internal func CreateLayout(
      dev VkDevice, vk VkDeviceDispatch, acc VulkanObjectAccounting?,
      sets ReadOnlySpan[VkDescriptorSetLayout],
      pushStages VkShaderStageFlags = 0u, pushBytes uint32 = 0u) VkPipelineLayout {
      fixed ptr *VkDescriptorSetLayout = sets {
        var push = VkPushConstantRange{ stageFlags: pushStages, size: pushBytes }
        return CreateLayout(dev, vk, acc, ptr, uint32(sets.Length),
          pushBytes > 0u ? &push : nil, pushBytes > 0u ? 1u : 0u)
      }
    }

    internal func CreateLayout(
      dev VkDevice, vk VkDeviceDispatch, acc VulkanObjectAccounting?,
      sets *VkDescriptorSetLayout, setCount uint32,
      pushes *VkPushConstantRange, pushCount uint32) VkPipelineLayout {
      vkNotNull((setCount == 0u || sets != nil) && (pushCount == 0u || pushes != nil), "layout")
      var h = VkPipelineLayout.Null
      var info = VkPipelineLayoutCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO, setLayoutCount: setCount,
        pSetLayouts: sets, pushConstantRangeCount: pushCount, pPushConstantRanges: pushes,
      }
      let res = vk.vkCreatePipelineLayout(dev, &info, nil, &h)
      return vkTrackCreate(res, h,
        h != VkPipelineLayout.Null, "vkCreatePipelineLayout", acc,
        (x) -> { vk.vkDestroyPipelineLayout(dev, x, nil) })
    }

    internal func CreateCompute(
      dev VkDevice, vk VkDeviceDispatch, cache VulkanPipelineCache,
      acc VulkanObjectAccounting?, mod VkShaderModule, layout VkPipelineLayout) VkPipeline {
      let entry *int8 = stackalloc[5]int8{int8('m'), int8('a'), int8('i'), int8('n'), int8(0)}
      var info = VkComputePipelineCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_COMPUTE_PIPELINE_CREATE_INFO,
        stage: vkStageInfo(VkConstants.VK_SHADER_STAGE_COMPUTE_BIT, mod, entry, nil),
        layout: layout, basePipelineIndex: -1,
      }
      var pipe = VkPipeline.Null
      return Finalize(dev, vk, acc, cache.CreateComputePipeline(&info, &pipe), pipe,
        "vkCreateComputePipelines")
    }

    internal func CreateGraphics(
      dev VkDevice, vk VkDeviceDispatch, cache VulkanPipelineCache,
      acc VulkanObjectAccounting?, vert VkShaderModule, frag VkShaderModule,
      layout VkPipelineLayout, fmt VkFormat, topo VkPrimitiveTopology,
      blend bool, writeMask uint32, vertSpec *VkSpecializationInfo) VkPipeline {
      let entry *int8 = stackalloc[5]int8{int8('m'), int8('a'), int8('i'), int8('n'), int8(0)}
      let stages *VkPipelineShaderStageCreateInfo = stackalloc[2]VkPipelineShaderStageCreateInfo
      stages[0] = vkStageInfo(VkConstants.VK_SHADER_STAGE_VERTEX_BIT, vert, entry, vertSpec)
      stages[1] = vkStageInfo(VkConstants.VK_SHADER_STAGE_FRAGMENT_BIT, frag, entry, nil)
      var vIn = VkPipelineVertexInputStateCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_PIPELINE_VERTEX_INPUT_STATE_CREATE_INFO,
      }
      var ia = VkPipelineInputAssemblyStateCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_PIPELINE_INPUT_ASSEMBLY_STATE_CREATE_INFO, topology: topo,
        primitiveRestartEnable: topo == VkConstants.VK_PRIMITIVE_TOPOLOGY_TRIANGLE_STRIP ? VkConstants.VK_TRUE : VkConstants.VK_FALSE,
      }
      var vp = VkPipelineViewportStateCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_PIPELINE_VIEWPORT_STATE_CREATE_INFO,
        viewportCount: 1u, scissorCount: 1u,
      }
      var rast = VkPipelineRasterizationStateCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_PIPELINE_RASTERIZATION_STATE_CREATE_INFO,
        polygonMode: VkConstants.VK_POLYGON_MODE_FILL, cullMode: uint32(VkConstants.VK_CULL_MODE_NONE),
        frontFace: VkConstants.VK_FRONT_FACE_COUNTER_CLOCKWISE, lineWidth: 1.0F,
      }
      var ms = VkPipelineMultisampleStateCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_PIPELINE_MULTISAMPLE_STATE_CREATE_INFO,
        rasterizationSamples: VkConstants.VK_SAMPLE_COUNT_1_BIT,
      }
      var att = vkBlendAtt(blend, writeMask)
      var cb = VkPipelineColorBlendStateCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_PIPELINE_COLOR_BLEND_STATE_CREATE_INFO,
        logicOpEnable: VkConstants.VK_FALSE, logicOp: VkConstants.VK_LOGIC_OP_COPY,
        attachmentCount: 1u, pAttachments: &att,
      }
      let dyns *VkDynamicState = stackalloc[2]VkDynamicState{
        VkConstants.VK_DYNAMIC_STATE_VIEWPORT, VkConstants.VK_DYNAMIC_STATE_SCISSOR,
      }
      var ds = VkPipelineDynamicStateCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_PIPELINE_DYNAMIC_STATE_CREATE_INFO,
        dynamicStateCount: 2u, pDynamicStates: dyns,
      }
      var colorFmt = fmt
      var rend = VkPipelineRenderingCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_PIPELINE_RENDERING_CREATE_INFO,
        colorAttachmentCount: 1u, pColorAttachmentFormats: &colorFmt,
      }
      var info = VkGraphicsPipelineCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_GRAPHICS_PIPELINE_CREATE_INFO, pNext: *void(&rend),
        stageCount: 2u, pStages: stages, pVertexInputState: &vIn, pInputAssemblyState: &ia,
        pViewportState: &vp, pRasterizationState: &rast, pMultisampleState: &ms,
        pColorBlendState: &cb, pDynamicState: &ds, layout: layout, renderPass: VkRenderPass.Null,
      }
      var pipe = VkPipeline.Null
      return Finalize(dev, vk, acc, cache.CreateGraphicsPipelines(1u, &info, &pipe), pipe,
        "vkCreateGraphicsPipelines")
    }

    private func Finalize(
      dev VkDevice, vk VkDeviceDispatch, acc VulkanObjectAccounting?,
      r VkResult, pipe VkPipeline, op string) VkPipeline ->
      vkTrackCreate(r, pipe, pipe != VkPipeline.Null, op, acc, (p) -> {
        var copy = p
        vkDestroyTraced(dev, FrameResourceKind.Pipeline, "pipeline.destroy", nil, ref copy,
          VkPipeline.Null, copy.Raw, (x) -> { vk.vkDestroyPipeline(dev, x, nil) })
      })
  }
}
