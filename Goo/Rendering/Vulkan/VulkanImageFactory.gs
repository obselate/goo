package Goo

import System
import System.Collections.Generic

internal data struct VulkanImageCreation(
  Image VkImage, ImageView VkImageView, Allocation VulkanMemoryAllocation) { }

private func DestroyHandle[T any](
  ref handle T, zero T, acc VulkanObjectAccounting?, ignore bool, fn Action[T]) {
  if EqualityComparer[T].Default.Equals(handle, zero) { return }
  let stale = handle
  handle = zero
  try { fn(stale) } catch (_ Exception) { if !ignore { rethrow } }
  VulkanImageFactory.ReleaseAccounting(acc, 1, ignore)
}

internal unsafe class VulkanImageFactory {
  private const StackDescLimit int32 = 64

  shared {
    internal func Create2D(
      d VkDevice, dp VkDeviceDispatch, alloc VulkanMemoryAllocator, acc VulkanObjectAccounting?,
      ext VkExtent2D, fmt VkFormat, usage VkImageUsageFlags, aspect VkImageAspectFlags,
      policy VulkanMemoryPolicy, ownerKind VulkanMemoryOwnerKind = VulkanMemoryOwnerKind.Image,
      mipLevels uint32 = 1u, forceDedicated bool = false, ownerId uint64 = 0uL) VulkanImageCreation {
      if ext.width == 0u || ext.height == 0u { throw ArgumentOutOfRangeException("extent") }
      if fmt == VkConstants.VK_FORMAT_UNDEFINED { throw ArgumentException("format") }
      if usage == 0u { throw ArgumentOutOfRangeException("usage") }
      if aspect == 0u { throw ArgumentOutOfRangeException("aspectMask") }
      var (img, view) = (VkImage.Null, VkImageView.Null)
      var mem VulkanMemoryAllocation? = nil
      var (imgAcc, viewAcc) = (false, false)
      var info = VkImageCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_CREATE_INFO,
        imageType: VkConstants.VK_IMAGE_TYPE_2D, format: fmt,
        extent: VkExtent3D{ width: ext.width, height: ext.height, depth: 1u },
        mipLevels: mipLevels, arrayLayers: 1u,
        samples: VkConstants.VK_SAMPLE_COUNT_1_BIT,
        tiling: VkConstants.VK_IMAGE_TILING_OPTIMAL, usage: usage,
        sharingMode: VkConstants.VK_SHARING_MODE_EXCLUSIVE,
        initialLayout: VkConstants.VK_IMAGE_LAYOUT_UNDEFINED,
      }
      try {
        let res = dp.vkCreateImage(d, &info, nil, &img)
        if res != VkConstants.VK_SUCCESS || img == VkImage.Null {
          throw InvalidOperationException("vkCreateImage failed: " + res.ToString())
        }
        if let a = acc {
          a.Allocate()
          imgAcc = true
        }
        let cr = alloc.AllocateImage(img, policy, forceDedicated, ownerId)
        mem = cr
        let color = (usage & uint32(VkConstants.VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT)) != 0u
        cr.ownerKind = ownerKind == VulkanMemoryOwnerKind.Image && color
          ? VulkanMemoryOwnerKind.LayerTarget : ownerKind
        if let rec = FrameRecorder.Current {
          alloc.ProfileAllocation(rec, cr, FrameTraceKind.ResourceLifecycle,
            VulkanDiagnosticEventIds.ResourceCreate, width: int32(ext.width),
            height: int32(ext.height), format: fmt, layers: 1u)
        }
        view = CreateView(d, dp, acc, img, VkConstants.VK_IMAGE_VIEW_TYPE_2D,
          fmt, aspect, 0u, 1u, mipLevels)
        viewAcc = acc != nil
        return VulkanImageCreation(img, view, cr)
      } catch (_ Exception) {
        DestroyImageView(d, dp, ref view, viewAcc ? acc : nil, true)
        DestroyImage(d, dp, ref img, imgAcc ? acc : nil, true)
        if let cr = mem { ReleaseAllocation(alloc, cr, true) }
        rethrow
      }
    }

    internal func CreateView(
      d VkDevice, dp VkDeviceDispatch, acc VulkanObjectAccounting?, img VkImage,
      vType VkImageViewType, fmt VkFormat, aspect VkImageAspectFlags,
      baseLayer uint32, layerCount uint32, levelCount uint32 = 1u,
      baseMipLevel uint32 = 0u) VkImageView {
      if img == VkImage.Null { throw ArgumentException("image") }
      if fmt == VkConstants.VK_FORMAT_UNDEFINED { throw ArgumentException("format") }
      if aspect == 0u { throw ArgumentOutOfRangeException("aspectMask") }
      if layerCount == 0u { throw ArgumentOutOfRangeException("layerCount") }
      var view = VkImageView.Null
      var tracked = false
      var info = VkImageViewCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_VIEW_CREATE_INFO,
        image: img, viewType: vType, format: fmt,
        subresourceRange: VkImageSubresourceRange{
          aspectMask: aspect, baseMipLevel: baseMipLevel, levelCount: levelCount,
          baseArrayLayer: baseLayer, layerCount: layerCount,
        },
      }
      try {
        let res = dp.vkCreateImageView(d, &info, nil, &view)
        if res != VkConstants.VK_SUCCESS || view == VkImageView.Null {
          throw InvalidOperationException("vkCreateImageView failed: " + res.ToString())
        }
        if let a = acc {
          a.Allocate()
          tracked = true
        }
        return view
      } catch (_ Exception) {
        DestroyImageView(d, dp, ref view, tracked ? acc : nil, true)
        rethrow
      }
    }

    internal func CreateSampler(
      d VkDevice, dp VkDeviceDispatch, acc VulkanObjectAccounting?,
      flt VkFilter, mip VkSamplerMipmapMode, maxLod float32, err string) VkSampler {
      let clamp = VkConstants.VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE
      var info = VkSamplerCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_SAMPLER_CREATE_INFO,
        magFilter: flt, minFilter: flt, mipmapMode: mip,
        addressModeU: clamp, addressModeV: clamp, addressModeW: clamp,
        maxLod: maxLod,
        borderColor: VkConstants.VK_BORDER_COLOR_FLOAT_TRANSPARENT_BLACK,
      }
      var res = VkSampler.Null
      if dp.vkCreateSampler(d, &info, nil, &res) != VkConstants.VK_SUCCESS
        || res == VkSampler.Null { throw InvalidOperationException(err) }
      try { acc?.Allocate() } catch (_ Exception) {
        dp.vkDestroySampler(d, res, nil)
        rethrow
      }
      return res
    }

    internal func AllocateCombinedSamplers(
      d VkDevice, dp VkDeviceDispatch, acc VulkanObjectAccounting?,
      layout VkDescriptorSetLayout, count int32, sets * VkDescriptorSet) VulkanDescriptorAllocation {
      var sz = VkDescriptorPoolSize{
        _type: VkConstants.VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER,
        descriptorCount: uint32(count),
      }
      if count <= StackDescLimit {
        let ls * VkDescriptorSetLayout = stackalloc[StackDescLimit]VkDescriptorSetLayout
        for i in 0 ... count { ls[i] = layout }
        return VulkanDescriptorFactory.CreatePoolAndAllocate(
          d, dp, acc, &sz, 1u, ls, uint32(count), sets)
      }
      let ls = [count]VkDescriptorSetLayout
      Array.Fill(ls, layout)
      fixed lp * VkDescriptorSetLayout = ls {
        return VulkanDescriptorFactory.CreatePoolAndAllocate(
          d, dp, acc, &sz, 1u, lp, uint32(count), sets)
      }
    }

    internal func ReleaseAccounting(acc VulkanObjectAccounting?, count int32, ignore bool) {
      guard let cur = acc else { return }
      for _ in 0 ... count {
        try { cur.Release() } catch (_ Exception) { if !ignore { rethrow } }
      }
    }

    internal func DestroyImageView(d VkDevice, dp VkDeviceDispatch, ref v VkImageView,
      acc VulkanObjectAccounting?, ignore bool) ->
      DestroyHandle(ref v, VkImageView.Null, acc, ignore, (h) -> { dp.vkDestroyImageView(d, h, nil) })

    internal func DestroyImage(d VkDevice, dp VkDeviceDispatch, ref im VkImage,
      acc VulkanObjectAccounting?, ignore bool) ->
      DestroyHandle(ref im, VkImage.Null, acc, ignore, (h) -> { dp.vkDestroyImage(d, h, nil) })

    internal func DestroyBuffer(d VkDevice, dp VkDeviceDispatch, ref b VkBuffer,
      acc VulkanObjectAccounting?, ignore bool) ->
      DestroyHandle(ref b, VkBuffer.Null, acc, ignore, (h) -> { dp.vkDestroyBuffer(d, h, nil) })

    internal func DestroyDescriptorPool(d VkDevice, dp VkDeviceDispatch, ref p VkDescriptorPool,
      acc VulkanObjectAccounting?, ignore bool) ->
      DestroyHandle(ref p, VkDescriptorPool.Null, acc, ignore, (h) -> {
        dp.vkDestroyDescriptorPool(d, h, nil)
      })

    internal func DestroySampler(d VkDevice, dp VkDeviceDispatch, ref s VkSampler,
      acc VulkanObjectAccounting?, ignore bool) ->
      DestroyHandle(ref s, VkSampler.Null, acc, ignore, (h) -> { dp.vkDestroySampler(d, h, nil) })

    internal func DestroyQueryPool(d VkDevice, dp VkDeviceDispatch, ref p VkQueryPool,
      acc VulkanObjectAccounting?, ignore bool) ->
      DestroyHandle(ref p, VkQueryPool.Null, acc, ignore, (h) -> { dp.vkDestroyQueryPool(d, h, nil) })

    internal func ReleaseAllocation(alloc VulkanMemoryAllocator,
      mem VulkanMemoryAllocation, ignore bool) {
      try { alloc.Release(mem) } catch (_ Exception) { if !ignore { rethrow } }
    }
  }
}
