package Goo

import System

// Window color target that keeps its pixels between frames. Presentation engines that hand out an arbitrary
// buffer for each acquired swapchain image (CAMetalLayer through MoltenVK) do not preserve per-index contents,
// so partial redraws accumulate here and each frame copies the whole target into the acquired image.
internal unsafe sealed class VulkanPersistentColorTarget {
    private let device VkDevice
    private let dispatch VkDeviceDispatch
    private let allocator VulkanMemoryAllocator
    private let objectAccounting VulkanObjectAccounting?
    private let extent VkExtent2D
    private var allocation VulkanMemoryAllocation? = nil
    private var recordedVersion uint64
    private var copyRecorded bool
    private var disposed bool
    internal var Image VkImage
    internal var ImageView VkImageView
    // Layout and scene version as of the last submitted frame; 0 means the contents are unknown.
    internal var Layout VkImageLayout = VkConstants.VK_IMAGE_LAYOUT_UNDEFINED
    internal var SceneVersion uint64

    internal init(
        nativeDevice VkDevice,
        nativeDispatch VkDeviceDispatch,
        memoryAllocator VulkanMemoryAllocator,
        accounting VulkanObjectAccounting?,
        targetExtent VkExtent2D,
        format VkFormat
    ) {
        device = nativeDevice
        dispatch = nativeDispatch
        allocator = memoryAllocator
        objectAccounting = accounting
        extent = targetExtent
        let creation = VulkanImageFactory.Create2D(
            device,
            dispatch,
            allocator,
            objectAccounting,
            extent,
            format,
            uint32(VkConstants.VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT)
            | uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_SRC_BIT),
            uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT),
            VulkanMemoryPolicy.DeviceLocalRequiredPreferred,
            forceDedicated: true
        )
        Image = creation.Image
        ImageView = creation.ImageView
        allocation = creation.Allocation
    }

    internal func RecordBeginRendering(commandBuffer VkCommandBuffer) {
        VulkanTransitions.RecordImage(
            commandBuffer,
            dispatch.vkCmdPipelineBarrier2,
            Image,
            VulkanTransitions.ColorSubresourceRange(),
            Layout,
            VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL,
            VkConstants.VK_PIPELINE_STAGE_2_ALL_TRANSFER_BIT,
            VkConstants.VK_ACCESS_2_NONE,
            VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT,
            VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_READ_BIT | VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT
        )
    }

    // Copies the target into the acquired swapchain image and leaves that image ready to present.
    // `rendered` is true when this frame's pass wrote the target; `sceneVersion` is what the target then holds.
    internal func RecordPresentCopy(
        commandBuffer VkCommandBuffer,
        swapchainImage VkImage,
        rendered bool,
        sceneVersion uint64
    ) {
        let barriers *VkImageMemoryBarrier2 = stackalloc[2]VkImageMemoryBarrier2{
            VkImageMemoryBarrier2{
                sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER_2,
                srcStageMask: if rendered {
                    VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT
                } else {
                    VkConstants.VK_PIPELINE_STAGE_2_NONE
                },
                srcAccessMask: if rendered {
                    VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT
                } else {
                    VkConstants.VK_ACCESS_2_NONE
                },
                dstStageMask: VkConstants.VK_PIPELINE_STAGE_2_ALL_TRANSFER_BIT,
                dstAccessMask: VkConstants.VK_ACCESS_2_TRANSFER_READ_BIT,
                oldLayout: if rendered {
                    VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL
                } else {
                    Layout
                },
                newLayout: VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
                srcQueueFamilyIndex: VkConstants.VK_QUEUE_FAMILY_IGNORED,
                dstQueueFamilyIndex: VkConstants.VK_QUEUE_FAMILY_IGNORED,
                image: Image,
                subresourceRange: VulkanTransitions.ColorSubresourceRange(),
            },
            VkImageMemoryBarrier2{
                sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER_2,
                srcStageMask: VkConstants.VK_PIPELINE_STAGE_2_ALL_TRANSFER_BIT,
                srcAccessMask: VkConstants.VK_ACCESS_2_NONE,
                dstStageMask: VkConstants.VK_PIPELINE_STAGE_2_ALL_TRANSFER_BIT,
                dstAccessMask: VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT,
                oldLayout: VkConstants.VK_IMAGE_LAYOUT_UNDEFINED,
                newLayout: VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL,
                srcQueueFamilyIndex: VkConstants.VK_QUEUE_FAMILY_IGNORED,
                dstQueueFamilyIndex: VkConstants.VK_QUEUE_FAMILY_IGNORED,
                image: swapchainImage,
                subresourceRange: VulkanTransitions.ColorSubresourceRange(),
            },
        }
        var dependency = VkDependencyInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_DEPENDENCY_INFO,
            imageMemoryBarrierCount: 2u,
            pImageMemoryBarriers: barriers,
        }
        let pipelineBarrier = dispatch.vkCmdPipelineBarrier2
        pipelineBarrier(commandBuffer, &dependency)

        // Mirroring the source and the destination alike makes this blit an exact copy that MoltenVK can only
        // perform as a draw into the swapchain image. A vkCmdCopyImage becomes a Metal blit pass instead, and on a
        // GPU busy with other processes a blit pass after the frame's render pass about doubled the frame's latency.
        var region = VkImageBlit{}
        region.srcSubresource = VkImageSubresourceLayers{
            aspectMask: uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT),
            layerCount: 1u,
        }
        region.dstSubresource = region.srcSubresource
        region.srcOffset0 = VkOffset3D{x: int32(extent.width)}
        region.srcOffset1 = VkOffset3D{y: int32(extent.height), z: 1}
        region.dstOffset0 = region.srcOffset0
        region.dstOffset1 = region.srcOffset1
        let blitImage = dispatch.vkCmdBlitImage
        blitImage(
            commandBuffer,
            Image,
            VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
            swapchainImage,
            VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL,
            1u,
            &region,
            VkConstants.VK_FILTER_NEAREST
        )

        VulkanTransitions.RecordImage(
            commandBuffer,
            pipelineBarrier,
            swapchainImage,
            VulkanTransitions.ColorSubresourceRange(),
            VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL,
            VkConstants.VK_IMAGE_LAYOUT_PRESENT_SRC_KHR,
            VkConstants.VK_PIPELINE_STAGE_2_ALL_TRANSFER_BIT,
            VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT,
            VkConstants.VK_PIPELINE_STAGE_2_BOTTOM_OF_PIPE_BIT,
            VkConstants.VK_ACCESS_2_NONE
        )
        recordedVersion = sceneVersion
        copyRecorded = true
    }

    // Forgets a copy recorded by a frame that was not submitted.
    internal func AbandonRecorded() {
        copyRecorded = false
    }

    // Publishes the recorded frame once its submission succeeded; later frames build on these contents.
    internal func CommitSubmitted() {
        if !copyRecorded {
            return
        }
        copyRecorded = false
        Layout = VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL
        SceneVersion = recordedVersion
    }

    internal func Dispose() {
        if disposed {
            return
        }
        disposed = true
        if ImageView != VkImageView.Null {
            let destroyImageView = dispatch.vkDestroyImageView
            destroyImageView(device, ImageView, nil)
            ImageView = VkImageView.Null
            objectAccounting?.Release()
        }
        if Image != VkImage.Null {
            let destroyImage = dispatch.vkDestroyImage
            destroyImage(device, Image, nil)
            Image = VkImage.Null
            objectAccounting?.Release()
        }
        if let owned = allocation {
            allocation = nil
            allocator.Release(owned)
        }
    }

    internal func DisposeAfterDeviceLoss() {
        try {
            Dispose()
        } catch (cleanup Exception) { }
    }
}
