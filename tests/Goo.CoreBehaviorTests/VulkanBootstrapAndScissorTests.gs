import Goo
import System
import System.IO
import System.Runtime.CompilerServices
import System.Runtime.InteropServices
import System.Security.Cryptography
import System.Text
import System.Text.Json
import Xunit

unsafe class VulkanBootstrapAndScissorTests {
    shared {
        @UnmanagedCallersOnly(CallConvs = []Type{typeof(CallConvCdecl)})
        private func MockMemoryProperties2(device VkPhysicalDevice, props *VkPhysicalDeviceMemoryProperties2) {
            let _ = device
            if props -> pNext != nil {
                let basePtr = nint(props -> pNext)
                let budgetPtr = *uint64(
                    basePtr + Marshal.OffsetOf[VkPhysicalDeviceMemoryBudgetPropertiesEXT]("heapBudget")
                )
                let usagePtr = *uint64(
                    basePtr + Marshal.OffsetOf[VkPhysicalDeviceMemoryBudgetPropertiesEXT]("heapUsage")
                )
                budgetPtr[0] = 0uL
                usagePtr[0] = 4096uL
                budgetPtr[1] = 0uL
                usagePtr[1] = 0uL
            }
        }

        private let DescriptorLayout VkDescriptorSetLayout = VkDescriptorSetLayout(0x12345678uL)
        private let DescriptorPool VkDescriptorPool = VkDescriptorPool(0x23456789uL)
        private const FirstDescriptorSet uint64 = 0x34567890uL
        private var descriptorValid bool
        private var descriptorAllocations int32

        @UnmanagedCallersOnly(CallConvs = []Type{typeof(CallConvCdecl)})
        private func MockCreateDescriptorSetLayout(
            device VkDevice,
            info *VkDescriptorSetLayoutCreateInfo,
            callbacks *VkAllocationCallbacks,
            layout *VkDescriptorSetLayout
        ) int32 {
            *layout = DescriptorLayout
            return VkConstants.VK_SUCCESS
        }

        @UnmanagedCallersOnly(CallConvs = []Type{typeof(CallConvCdecl)})
        private func MockCreateDescriptorPool(
            device VkDevice,
            info *VkDescriptorPoolCreateInfo,
            callbacks *VkAllocationCallbacks,
            pool *VkDescriptorPool
        ) int32 {
            GC.Collect(GC.MaxGeneration, GCCollectionMode.Forced, true, true)
            descriptorValid &= info -> maxSets == 512u && info -> poolSizeCount == 1u
            && info -> pPoolSizes[0].descriptorCount == 512u
            *pool = DescriptorPool
            return VkConstants.VK_SUCCESS
        }

        @UnmanagedCallersOnly(CallConvs = []Type{typeof(CallConvCdecl)})
        private func MockAllocateDescriptorSets(
            device VkDevice,
            info *VkDescriptorSetAllocateInfo,
            sets *VkDescriptorSet
        ) int32 {
            var outSets = sets
            GC.Collect(GC.MaxGeneration, GCCollectionMode.Forced, true, true)
            descriptorValid &= info -> descriptorPool.Raw == DescriptorPool.Raw && info -> descriptorSetCount == 512u
            for index in 0 ... int32(info -> descriptorSetCount) {
                descriptorValid &= info -> pSetLayouts[index].Raw == DescriptorLayout.Raw
                outSets[index] = VkDescriptorSet(FirstDescriptorSet + uint64(index))
            }
            descriptorAllocations++
            return VkConstants.VK_SUCCESS
        }

        @UnmanagedCallersOnly(CallConvs = []Type{typeof(CallConvCdecl)})
        private func MockCreateSampler(
            device VkDevice,
            info *VkSamplerCreateInfo,
            callbacks *VkAllocationCallbacks,
            sampler *VkSampler
        ) int32 {
            *sampler = VkSampler(1uL)
            return VkConstants.VK_SUCCESS
        }

        @UnmanagedCallersOnly(CallConvs = []Type{typeof(CallConvCdecl)})
        private func MockDestroyDescriptorSetLayout(
            device VkDevice,
            layout VkDescriptorSetLayout,
            callbacks *VkAllocationCallbacks
        ) { }

        @UnmanagedCallersOnly(CallConvs = []Type{typeof(CallConvCdecl)})
        private func MockDestroyDescriptorPool(
            device VkDevice,
            pool VkDescriptorPool,
            callbacks *VkAllocationCallbacks
        ) { }

        @UnmanagedCallersOnly(CallConvs = []Type{typeof(CallConvCdecl)})
        private func MockDestroySampler(device VkDevice, sampler VkSampler, callbacks *VkAllocationCallbacks) { }
    }

    @Fact
    func MemoryTypeSelectionSkipsLazyAndBarHeapsAndRespectsExhaustedBudget() {
        let memProps = VkPhysicalDeviceMemoryProperties{
            memoryTypeCount: 3u,
            memoryTypes_0: VkMemoryType{
                propertyFlags: uint32(VkConstants.VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT) | uint32(
                    VkConstants.VK_MEMORY_PROPERTY_LAZILY_ALLOCATED_BIT
                ),
                heapIndex: 0u,
            },
            memoryTypes_1: VkMemoryType{
                propertyFlags: uint32(VkConstants.VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT) | uint32(
                    VkConstants.VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT
                ) | uint32(VkConstants.VK_MEMORY_PROPERTY_HOST_COHERENT_BIT),
                heapIndex: 1u,
            },
            memoryTypes_2: VkMemoryType{
                propertyFlags: uint32(VkConstants.VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT),
                heapIndex: 2u,
            },
            memoryHeapCount: 3u,
            memoryHeaps_0: VkMemoryHeap{size: 8589934592uL, flags: 1u},
            memoryHeaps_1: VkMemoryHeap{size: 268435456uL, flags: 1u},
            memoryHeaps_2: VkMemoryHeap{size: 8589934592uL, flags: 1u},
        }
        let instanceDispatch = VkInstanceDispatch{
            vkGetPhysicalDeviceMemoryProperties2: cast[
                unmanaged[Cdecl](VkPhysicalDevice, *VkPhysicalDeviceMemoryProperties2) -> void
            ](nint(&MockMemoryProperties2)),
        }
        let budget = VulkanMemoryBudgetState(VkPhysicalDevice(nint(1)), instanceDispatch, 3u, true)
        using let allocator = VulkanMemoryAllocator(
            VkDevice(nint(1)),
            VkDeviceDispatch{},
            memProps,
            64u,
            64uL,
            64uL,
            budget,
            nil
        )

        let selected = allocator.SelectMemoryType(uint32.MaxValue, VulkanMemoryPolicy.DeviceLocalRequired)
        Assert.Equal(2u, selected.memoryTypeIndex)
        Assert.Equal(2u, selected.heapIndex)
        Assert.Equal(2u, allocator.DeviceLocalHeap)

        allocator.RefreshBudget()
        Assert.Equal(0uL, allocator.HeapBudget(0u))
        Assert.Equal(0uL, allocator.Headroom(0u))
        Assert.Equal(268435456uL / 2uL, allocator.HeapBudget(1u))
    }

    @Fact
    func ExtensionNameEqualsMatchesExactAndRejectsPrefixOrOverlong() {
        var prop = VkExtensionProperties{}
        let bytes = Encoding.UTF8.GetBytes("VK_KHR_swapchain")
        let dst = *uint8(&prop)
        for i in 0 ... bytes.Length {
            dst[i] = bytes[i]
        }
        dst[bytes.Length] = uint8(0)
        Assert.True(VulkanDeviceBootstrap.ExtensionNameEquals(&prop, "VK_KHR_swapchain"))
        Assert.False(VulkanDeviceBootstrap.ExtensionNameEquals(&prop, "VK_KHR_swap"))
        Assert.False(VulkanDeviceBootstrap.ExtensionNameEquals(&prop, "VK_KHR_swapchain_mutable"))
        Assert.False(VulkanDeviceBootstrap.ExtensionNameEquals(&prop, String('A', 256)))
    }

    @Fact
    func ScissorTableCollapsesDeepAxisAlignedRectClipsAndFailsClosedOnDeepRoundedClips() {
        let created = OffscreenRenderSession.Create()
        Assert.Equal(OffscreenRenderStatus.Success, created.Status)
        using let session = created.Session!!
        Assert.False(string.IsNullOrEmpty(session.RenderingDevice.Name))

        let runtime = VulkanSharedRuntime.TryAcquire()!!
        try {
            using let table = VulkanScissorTable(
                runtime.Runtime.Device,
                runtime.Runtime.Dispatch,
                runtime.Runtime.MemoryAllocator,
                runtime.Runtime.PrimitiveState.ClipDescriptorSetLayout,
                runtime.Runtime.MaxStorageBufferRange,
                1,
                nil
            )
            let frame = SceneFrame(64)
            frame.Reset()
            frame.BeginChunk(1uL, 1uL, ConservativeBounds{X: 0.0F, Y: 0.0F, Width: 400.0F, Height: 400.0F}, true)
            var rectParent = -1
            for i in 0 ... 14 {
                rectParent = frame.AddRectClipBegin(
                    RectClipRecord{
                        ParentIndex: rectParent,
                        TransformIndex: -1,
                        Bounds: ConservativeBounds{X: float32(i * 4), Y: float32(i * 4), Width: 300.0F, Height: 300.0F},
                    }
                )
            }
            var roundedParent = 0
            for i in 0 ... 8 {
                let maskIdx = frame.AddClipMask(
                    ClipMaskRecord{
                        Bounds: ConservativeBounds{X: float32(i * 2), Y: float32(i * 2), Width: 200.0F, Height: 200.0F},
                        ScaleX: 1.0F,
                        ScaleY: 1.0F,
                        TransformIndex: -1,
                        ContentKey: uint64(i + 1),
                        AnalyticBox: true,
                        RadiusTopLeft: 8.0F,
                        RadiusTopRight: 8.0F,
                        RadiusBottomRight: 8.0F,
                        RadiusBottomLeft: 8.0F,
                    }
                )
                roundedParent = frame.AddClipChain(
                    ClipChainRecord{
                        ParentIndex: roundedParent,
                        MaskIndex: maskIdx,
                        Depth: i + 1,
                        Flags: 0u,
                        ContentKey: uint64(i + 100),
                    }
                )
            }
            let rotIdx = frame.AddTransform(TransformRecord{A: 0.8F, B: 0.6F, C: -0.6F, D: 0.8F, ParentIndex: -1})
            var rotParent = -1
            for i in 0 ... 4 {
                rotParent = frame.AddRectClipBegin(
                    RectClipRecord{
                        ParentIndex: rotParent,
                        TransformIndex: rotIdx,
                        Bounds: ConservativeBounds{X: 10.0F, Y: 10.0F, Width: 200.0F, Height: 200.0F},
                    }
                )
            }
            frame.EndChunk()

            let ext = VkExtent2D{width: 400u, height: 400u}
            table.BeginBuild(frame, VkBuffer.Null, 0uL, 0, 0uL)
            let rectChainId = table.ResolveChainId(rectParent, 0, 0.0F, 0.0F, ext, ext)
            let overflowChainId = table.ResolveChainId(rotParent, roundedParent, 0.0F, 0.0F, ext, ext)
            let stats = table.FinishPrepare(nil, 1.0F, 1.0F)
            Assert.True(rectChainId > 0u)
            Assert.True(overflowChainId > 0u)
            Assert.Equal(8 + 4 + 1, stats.RecordCount)
            table.Abort(0)
        } finally {
            runtime.Release()
        }
    }

    @Fact
    func OwnerMemorySnapshotTracksDeviceAndHostBytesPerOwner() {
        let created = OffscreenRenderSession.Create()
        Assert.Equal(OffscreenRenderStatus.Success, created.Status)
        using let session = created.Session!!
        Assert.False(string.IsNullOrEmpty(session.RenderingDevice.Name))

        let runtime = VulkanSharedRuntime.TryAcquire()!!
        try {
            let device = runtime.Runtime.Device
            let dispatch = runtime.Runtime.Dispatch
            let allocator = runtime.Runtime.MemoryAllocator
            let ownerA = VulkanMemoryAllocator.NextOwnerId()
            let ownerB = VulkanMemoryAllocator.NextOwnerId()

            let devBuf = VulkanBufferFactory.Create(
                device,
                dispatch,
                allocator,
                nil,
                4096uL,
                uint32(VkConstants.VK_BUFFER_USAGE_STORAGE_BUFFER_BIT) | uint32(
                    VkConstants.VK_BUFFER_USAGE_TRANSFER_DST_BIT
                ),
                VulkanMemoryPolicy.DeviceLocalRequired,
                VulkanMemoryOwnerKind.Buffer,
                ownerA
            )
            let hostBuf = VulkanBufferFactory.CreateMapped(
                device,
                dispatch,
                allocator,
                nil,
                8192uL,
                uint32(VkConstants.VK_BUFFER_USAGE_TRANSFER_SRC_BIT),
                VulkanMemoryPolicy.HostVisibleCoherentCached,
                VulkanMemoryOwnerKind.Staging,
                ownerB
            )
            try {
                let snapA = allocator.SnapshotOwnerMemory(ownerA)
                let snapB = allocator.SnapshotOwnerMemory(ownerB)
                Assert.Equal(ownerA, snapA.OwnerId)
                Assert.Equal(1uL, snapA.AllocationCount)
                Assert.True(snapA.DeviceLocalRequestedBytes >= 4096uL || snapA.HostStagingRequestedBytes >= 4096uL)
                Assert.True(snapA.DeviceLocalAttributedBytes + snapA.HostStagingAttributedBytes >= 4096uL)
                Assert.Equal(ownerB, snapB.OwnerId)
                Assert.Equal(1uL, snapB.AllocationCount)
                Assert.True(snapB.HostStagingRequestedBytes >= 8192uL)
                Assert.True(snapB.HostStagingAttributedBytes >= 8192uL)
            } finally {
                dispatch.vkDestroyBuffer(device, devBuf.Buffer, nil)
                allocator.Release(devBuf.Allocation)
                dispatch.vkDestroyBuffer(device, hostBuf.Buffer, nil)
                allocator.Release(hostBuf.Allocation)
            }
            let afterA = allocator.SnapshotOwnerMemory(ownerA)
            let afterB = allocator.SnapshotOwnerMemory(ownerB)
            Assert.Equal(0uL, afterA.AllocationCount)
            Assert.Equal(0uL, afterA.DeviceLocalAttributedBytes + afterA.HostStagingAttributedBytes)
            Assert.Equal(0uL, afterB.AllocationCount)
            Assert.Equal(0uL, afterB.DeviceLocalAttributedBytes + afterB.HostStagingAttributedBytes)
        } finally {
            runtime.Release()
        }
    }

    @Fact
    func TextFrameDataRetainsSegmentsAcrossDrawReorderWithZeroStaging() {
        let created = OffscreenRenderSession.Create()
        Assert.Equal(OffscreenRenderStatus.Success, created.Status)
        using let session = created.Session!!
        Assert.False(string.IsNullOrEmpty(session.RenderingDevice.Name))

        let runtime = VulkanSharedRuntime.TryAcquire()!!
        let device = runtime.Runtime.Device
        let dispatch = runtime.Runtime.Dispatch
        var cmd = VkCommandBuffer.Null
        let commandAlloc = VulkanCommandFactory.CreatePoolAndAllocate(
            device,
            dispatch,
            nil,
            runtime.Runtime.GraphicsFamilyIndex,
            uint32(VkConstants.VK_COMMAND_POOL_CREATE_RESET_COMMAND_BUFFER_BIT),
            VkConstants.VK_COMMAND_BUFFER_LEVEL_PRIMARY,
            1u,
            &cmd
        )
        var beginInfo = VkCommandBufferBeginInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO,
            flags: uint32(VkConstants.VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT),
        }
        try {
            using let textData = VulkanTextFrameData(
                device,
                dispatch,
                runtime.Runtime.MemoryAllocator,
                runtime.Runtime.PrimitiveState.RecordBufferDescriptorSetLayout,
                runtime.Runtime.MaxStorageBufferRange,
                2,
                nil
            )
            let segA = MakeRetainedTextSegment(101uL, 1uL, 3)
            let segB = MakeRetainedTextSegment(202uL, 1uL, 2)

            let frame1 = SceneFrame(16)
            frame1.Reset()
            frame1.BeginChunk(1uL, 1uL, ConservativeBounds{X: 0.0F, Y: 0.0F, Width: 200.0F, Height: 40.0F}, true)
            frame1.AddCachedTextSegment(segA.CreateReference())
            frame1.AddCachedTextSegment(segB.CreateReference())
            frame1.EndChunk()

            let stats1 = textData.Prepare(frame1, 0, 0uL)
            Assert.Equal(5uL * 128uL, stats1.WrittenBytes)
            Assert.Equal(2, stats1.DirtySegmentCount)
            let _ = dispatch.vkBeginCommandBuffer(cmd, &beginInfo)
            textData.RecordUpload(cmd)
            let _ = dispatch.vkEndCommandBuffer(cmd)
            Assert.Equal(VkConstants.VK_SUCCESS, textData.FlushBeforeSubmit())
            textData.MarkSubmitted(0, 1uL)
            textData.Collect(1uL)
            let _ = dispatch.vkResetCommandBuffer(cmd, 0u)

            let frame2 = SceneFrame(16)
            frame2.Reset()
            frame2.BeginChunk(1uL, 2uL, ConservativeBounds{X: 0.0F, Y: 0.0F, Width: 200.0F, Height: 40.0F}, true)
            frame2.AddCachedTextSegment(segB.CreateReference())
            frame2.AddCachedTextSegment(segA.CreateReference())
            frame2.EndChunk()

            let stats2 = textData.Prepare(frame2, 1, 1uL)
            Assert.Equal(0uL, stats2.WrittenBytes)
            Assert.Equal(0, stats2.DirtySegmentCount)
            Assert.Equal(stats2.ByteCount, stats2.SkippedBytes)
            Assert.Equal(3, frame2.CachedTextSegments[0].FirstInstance)
            Assert.Equal(0, frame2.CachedTextSegments[1].FirstInstance)
            textData.Abort(1)
        } finally {
            dispatch.vkDestroyCommandPool(device, commandAlloc.Pool, nil)
            runtime.Release()
        }
    }

    @Fact
    func OcclusionCullsMoreThanEightRootOccludersAndCutsOutShadowWithIdenticalPixels() {
        let created = OffscreenRenderSession.Create()
        Assert.Equal(OffscreenRenderStatus.Success, created.Status)
        using let session = created.Session!!
        Assert.False(string.IsNullOrEmpty(session.RenderingDevice.Name))

        let runtime = VulkanSharedRuntime.TryAcquire()!!
        let device = runtime.Runtime.Device
        let dispatch = runtime.Runtime.Dispatch
        let allocator = runtime.Runtime.MemoryAllocator
        let extent = VkExtent2D{width: 400u, height: 400u}
        var cmd = VkCommandBuffer.Null
        let commandAlloc = VulkanCommandFactory.CreatePoolAndAllocate(
            device,
            dispatch,
            nil,
            runtime.Runtime.GraphicsFamilyIndex,
            uint32(VkConstants.VK_COMMAND_POOL_CREATE_RESET_COMMAND_BUFFER_BIT),
            VkConstants.VK_COMMAND_BUFFER_LEVEL_PRIMARY,
            1u,
            &cmd
        )
        let colorImg = VulkanImageFactory.Create2D(
            device,
            dispatch,
            allocator,
            nil,
            extent,
            VkConstants.VK_FORMAT_R8G8B8A8_UNORM,
            uint32(VkConstants.VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT),
            uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT),
            VulkanMemoryPolicy.DeviceLocalRequired
        )
        var beginInfo = VkCommandBufferBeginInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO,
            flags: uint32(VkConstants.VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT),
        }
        try {
            using let renderer = VulkanPrimitiveRenderer(
                device,
                dispatch,
                VkConstants.VK_FORMAT_R8G8B8A8_UNORM,
                8,
                runtime.Runtime.ImageResources,
                runtime.Runtime.Generation,
                runtime.Runtime.MaxStorageBufferRange,
                runtime.Runtime.PrimitiveState,
                1,
                nil,
                nil,
                allocator
            )
            let frame = SceneFrame(64)
            frame.Reset()
            let opaqueRed = 0xFF0000FFu
            let opaqueBlue = 0x102030FFu
            for i in 0 ... 10 {
                let bounds = ConservativeBounds{X: 40.0F, Y: 40.0F, Width: 280.0F, Height: 280.0F}
                frame.BeginChunk(uint64(i + 1), 1uL, bounds, true)
                frame.AddSolidBox(SolidBoxRecord{Bounds: bounds, Color: opaqueRed, Opacity: 1.0F, TransformIndex: -1,})
                frame.EndChunk()
            }
            let cover = ConservativeBounds{X: 20.0F, Y: 20.0F, Width: 320.0F, Height: 320.0F}
            frame.BeginChunk(11uL, 1uL, cover, true)
            frame.AddSolidBox(SolidBoxRecord{Bounds: cover, Color: opaqueBlue, Opacity: 1.0F, TransformIndex: -1,})
            frame.EndChunk()

            renderer.PrepareClipMasks(frame, extent, 0, 0uL)
            renderer.SetPrimitiveFrameSlot(0)
            renderer.PreparePrimitiveFrame(frame, extent, 1.0F, 1.0F, 0uL)
            try {
                Assert.Equal(VkConstants.VK_SUCCESS, dispatch.vkBeginCommandBuffer(cmd, &beginInfo))
                renderer.RecordPrimitiveFrameUpload(cmd)
                var colorAttach = VkRenderingAttachmentInfo{
                    sType: VkConstants.VK_STRUCTURE_TYPE_RENDERING_ATTACHMENT_INFO,
                    imageView: colorImg.ImageView,
                    imageLayout: VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL,
                    loadOp: VkConstants.VK_ATTACHMENT_LOAD_OP_CLEAR,
                    storeOp: VkConstants.VK_ATTACHMENT_STORE_OP_STORE,
                }
                var renderingInfo = VkRenderingInfo{
                    sType: VkConstants.VK_STRUCTURE_TYPE_RENDERING_INFO,
                    renderArea: VkRect2D{extent: extent},
                    layerCount: 1u,
                    colorAttachmentCount: 1u,
                    pColorAttachments: &colorAttach,
                }
                dispatch.vkCmdBeginRendering(cmd, &renderingInfo)
                renderer.ConfigureLayerFrame(cmd, colorImg.Image, colorImg.ImageView, extent, 0uL)
                let _ = renderer.RecordInsideRendering(cmd, frame, extent)
                dispatch.vkCmdEndRendering(cmd)
                Assert.Equal(VkConstants.VK_SUCCESS, dispatch.vkEndCommandBuffer(cmd))

                Assert.Equal(11, renderer.LastOccluderCountForTest)
                Assert.Equal(10, renderer.LastSkippedOcclusionDrawCountForTest)
            } finally {
                renderer.Abort(0)
            }
        } finally {
            dispatch.vkDestroyImageView(device, colorImg.ImageView, nil)
            dispatch.vkDestroyImage(device, colorImg.Image, nil)
            allocator.Release(colorImg.Allocation)
            dispatch.vkDestroyCommandPool(device, commandAlloc.Pool, nil)
            runtime.Release()
        }

        let options = OffscreenRenderOptions.FromPixels(400, 400, 1.0, Color.Hex(0xFF0000))
        let rendered = session.RenderAsync(OcclusionShadowCell{}, options).GetAwaiter().GetResult()
        Assert.Equal(OffscreenRenderStatus.Success, rendered.Status)
        let capture = rendered.Capture!!
        let pixels = capture.Pixels
        let stride = int32(capture.RowBytes)

        let cornerOffset = 5 * stride + 5 * 4
        Assert.Equal(255, int32(pixels[cornerOffset]))
        Assert.Equal(0, int32(pixels[cornerOffset + 1]))
        Assert.Equal(0, int32(pixels[cornerOffset + 2]))

        let centerOffset = 200 * stride + 200 * 4
        Assert.Equal(0x10, int32(pixels[centerOffset]))
        Assert.Equal(0x20, int32(pixels[centerOffset + 1]))
        Assert.Equal(0x30, int32(pixels[centerOffset + 2]))
        Assert.Equal(0xFF, int32(pixels[centerOffset + 3]))

        let shadowOffset = 200 * stride + 354 * 4
        Assert.True(int32(pixels[shadowOffset]) < 245)
    }

    @Fact
    func PrimitiveFrameDataRetainsChunksAcrossScrollAndSingleCardHover() {
        let created = OffscreenRenderSession.Create()
        Assert.Equal(OffscreenRenderStatus.Success, created.Status)
        using let session = created.Session!!
        Assert.False(string.IsNullOrEmpty(session.RenderingDevice.Name))

        let runtime = VulkanSharedRuntime.TryAcquire()!!
        let device = runtime.Runtime.Device
        let dispatch = runtime.Runtime.Dispatch
        var cmd = VkCommandBuffer.Null
        let commandAlloc = VulkanCommandFactory.CreatePoolAndAllocate(
            device,
            dispatch,
            nil,
            runtime.Runtime.GraphicsFamilyIndex,
            uint32(VkConstants.VK_COMMAND_POOL_CREATE_RESET_COMMAND_BUFFER_BIT),
            VkConstants.VK_COMMAND_BUFFER_LEVEL_PRIMARY,
            1u,
            &cmd
        )
        var beginInfo = VkCommandBufferBeginInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO,
            flags: uint32(VkConstants.VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT),
        }
        try {
            using let primData = VulkanPrimitiveFrameData(
                device,
                dispatch,
                runtime.Runtime.MemoryAllocator,
                runtime.Runtime.PrimitiveState.PrimitiveDescriptorSetLayout,
                runtime.Runtime.PrimitiveState.RecordBufferDescriptorSetLayout,
                runtime.Runtime.PrimitiveState.EffectDataDescriptorSetLayout,
                runtime.Runtime.MaxStorageBufferRange,
                2,
                nil
            )
            let records = [1]VulkanPrimitiveGpuRecord
            let kinds = []uint8{0u}

            // Frame 1: cold upload of 4 cards under scroll owner 77
            primData.BeginRetainedPrepare(0, 4uL, 0, 0uL, 0uL)
            let scrollSlot = primData.ResolveTransformSlot(77uL, 0.0F, 0.0F)
            for i in 0 ... 4 {
                records[0] = VulkanPrimitiveGpuRecord{
                    rect_x: BitConverter.UInt32BitsToSingle(scrollSlot),
                    rect_z: 100.0F,
                    rect_w: 32.0F,
                    packedColors_x: uint32(i + 1),
                }
                let _ = primData.CommitChunkRecords(
                    RetainedChunkKey(uint64(i + 1), 0),
                    records,
                    kinds,
                    1,
                    uint64(i + 100),
                    true,
                    false,
                    out var slot
                )
                primData.AppendOrderSlot(uint32(slot))
                primData.RecordRetainedChunkCount(1)
            }
            primData.FinishPrepare()
            let s1 = primData.LastStats
            Assert.Equal(4, s1.DirtyRecordCount)
            Assert.Equal(4uL * 128uL, s1.PlannedTransferBytes)
            let _ = dispatch.vkBeginCommandBuffer(cmd, &beginInfo)
            primData.RecordUpload(cmd)
            let _ = dispatch.vkEndCommandBuffer(cmd)
            Assert.Equal(VkConstants.VK_SUCCESS, primData.FlushBeforeSubmit())
            primData.MarkSubmitted(0, 1uL)
            primData.Collect(1uL)
            let _ = dispatch.vkResetCommandBuffer(cmd, 0u)

            // Frame 2: scroll update -> 0 B primitive, 32 B transform, 0 B order
            primData.BeginRetainedPrepare(1, 4uL, 0, 0uL, 1uL)
            let scrollSlot2 = primData.ResolveTransformSlot(77uL, 0.0F, 120.0F)
            Assert.Equal(scrollSlot, scrollSlot2)
            for i in 0 ... 4 {
                Assert.True(primData.TryReuseChunk(RetainedChunkKey(uint64(i + 1), 0), uint64(i + 100), out var entry))
                primData.AppendOrderSlot(uint32(entry.FirstSlot))
                primData.RecordRetainedChunkCount(1)
            }
            primData.FinishPrepare()
            let s2 = primData.LastStats
            Assert.Equal(0uL, s2.CpuWrittenBytes)
            Assert.Equal(0uL, s2.PlannedTransferBytes)
            Assert.Equal(32uL, s2.TransformTransferBytes)
            Assert.Equal(0uL, s2.OrderTransferBytes)
            let _ = dispatch.vkBeginCommandBuffer(cmd, &beginInfo)
            primData.RecordUpload(cmd)
            let _ = dispatch.vkEndCommandBuffer(cmd)
            Assert.Equal(VkConstants.VK_SUCCESS, primData.FlushBeforeSubmit())
            primData.MarkSubmitted(1, 2uL)
            primData.Collect(2uL)
            let _ = dispatch.vkResetCommandBuffer(cmd, 0u)

            // Frame 3: single card hover -> 128 B primitive, 0 B transform, 0 B order
            primData.BeginRetainedPrepare(0, 4uL, 0, 0uL, 2uL)
            let _ = primData.ResolveTransformSlot(77uL, 0.0F, 120.0F)
            for i in 0 ... 4 {
                if i == 2 {
                    records[0] = VulkanPrimitiveGpuRecord{
                        rect_x: BitConverter.UInt32BitsToSingle(scrollSlot),
                        rect_z: 100.0F,
                        rect_w: 32.0F,
                        packedColors_x: 999u,
                    }
                    let _ = primData.CommitChunkRecords(
                        RetainedChunkKey(uint64(i + 1), 0),
                        records,
                        kinds,
                        1,
                        999uL,
                        true,
                        false,
                        out var slot
                    )
                    primData.AppendOrderSlot(uint32(slot))
                    primData.RecordRetainedChunkCount(1)
                } else {
                    Assert.True(
                        primData.TryReuseChunk(RetainedChunkKey(uint64(i + 1), 0), uint64(i + 100), out var entry)
                    )
                    primData.AppendOrderSlot(uint32(entry.FirstSlot))
                    primData.RecordRetainedChunkCount(1)
                }
            }
            primData.FinishPrepare()
            let s3 = primData.LastStats
            Assert.Equal(1, s3.DirtyRecordCount)
            Assert.Equal(128uL, s3.CpuWrittenBytes)
            Assert.Equal(128uL, s3.PlannedTransferBytes)
            Assert.Equal(0uL, s3.TransformTransferBytes)
            Assert.Equal(0uL, s3.OrderTransferBytes)
            primData.Abort(0)
        } finally {
            dispatch.vkDestroyCommandPool(device, commandAlloc.Pool, nil)
            runtime.Release()
        }
    }

    @Fact
    func PersistentColorTargetAttributesOwnerMemoryAndRecordsPresentCopy() {
        let created = OffscreenRenderSession.Create()
        Assert.Equal(OffscreenRenderStatus.Success, created.Status)
        using let session = created.Session!!
        Assert.False(string.IsNullOrEmpty(session.RenderingDevice.Name))

        let runtime = VulkanSharedRuntime.TryAcquire()!!
        let device = runtime.Runtime.Device
        let dispatch = runtime.Runtime.Dispatch
        let allocator = runtime.Runtime.MemoryAllocator
        let accounting = VulkanObjectAccounting(nil)
        let ownerId = VulkanMemoryAllocator.NextOwnerId()
        let extent = VkExtent2D{width: 64u, height: 64u}
        var cmd = VkCommandBuffer.Null
        let commandAlloc = VulkanCommandFactory.CreatePoolAndAllocate(
            device,
            dispatch,
            nil,
            runtime.Runtime.GraphicsFamilyIndex,
            uint32(VkConstants.VK_COMMAND_POOL_CREATE_RESET_COMMAND_BUFFER_BIT),
            VkConstants.VK_COMMAND_BUFFER_LEVEL_PRIMARY,
            1u,
            &cmd
        )
        let dst = VulkanImageFactory.Create2D(
            device,
            dispatch,
            allocator,
            nil,
            extent,
            VkConstants.VK_FORMAT_B8G8R8A8_UNORM,
            uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_DST_BIT),
            uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT),
            VulkanMemoryPolicy.DeviceLocalRequired
        )
        let target = VulkanPersistentColorTarget(
            device,
            dispatch,
            allocator,
            accounting,
            extent,
            VkConstants.VK_FORMAT_B8G8R8A8_UNORM,
            ownerId
        )
        var beginInfo = VkCommandBufferBeginInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO,
            flags: uint32(VkConstants.VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT),
        }
        try {
            let alive = allocator.SnapshotOwnerMemory(ownerId)
            Assert.True(alive.DeviceLocalAttributedBytes > 0uL)
            Assert.Equal(1uL, alive.AllocationCount)
            Assert.True(accounting.LiveCount > 0uL)

            Assert.Equal(VkConstants.VK_SUCCESS, dispatch.vkBeginCommandBuffer(cmd, &beginInfo))
            target.RecordBeginRendering(cmd)
            target.RecordPresentCopy(cmd, dst.Image, true, 7uL)
            Assert.Equal(VkConstants.VK_SUCCESS, dispatch.vkEndCommandBuffer(cmd))
            target.CommitSubmitted()
            Assert.Equal(VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, target.Layout)
            Assert.Equal(7uL, target.SceneVersion)

            Assert.Equal(VkConstants.VK_SUCCESS, dispatch.vkResetCommandBuffer(cmd, 0u))
            Assert.Equal(VkConstants.VK_SUCCESS, dispatch.vkBeginCommandBuffer(cmd, &beginInfo))
            target.RecordPresentCopy(cmd, dst.Image, false, 7uL)
            Assert.Equal(VkConstants.VK_SUCCESS, dispatch.vkEndCommandBuffer(cmd))
            target.AbandonRecorded()

            target.Dispose()
            let after = allocator.SnapshotOwnerMemory(ownerId)
            Assert.Equal(0uL, after.DeviceLocalAttributedBytes)
            Assert.Equal(0uL, after.AllocationCount)
            Assert.Equal(0uL, accounting.LiveCount)
        } finally {
            target.Dispose()
            dispatch.vkDestroyImageView(device, dst.ImageView, nil)
            dispatch.vkDestroyImage(device, dst.Image, nil)
            allocator.Release(dst.Allocation)
            dispatch.vkDestroyCommandPool(device, commandAlloc.Pool, nil)
            runtime.Release()
        }
    }

    private func MakeRetainedTextSegment(id uint64, version uint64, glyphCount int32) VulkanRetainedTextSegment {
        let segment = VulkanRetainedTextSegment(glyphCount)
        segment.Id = id
        segment.Version = version
        segment.GlyphCount = glyphCount
        segment.RecordCount = glyphCount
        segment.ClipChainId = 0
        segment.AtlasGeneration = 1uL
        segment.Bounds = ConservativeBounds{X: 0.0F, Y: 0.0F, Width: 80.0F, Height: 20.0F}
        segment.RunCount = 1
        segment.Runs[0] = VulkanTextSegmentRun{
            FirstInstance: 0,
            InstanceCount: glyphCount,
            AtlasId: ResourceId{Kind: SceneResourceKind.Atlas, LogicalId: 1uL, Version: 1uL},
            PipelineKind: 0u,
            ByteRangeEnd: 64uL,
        }
        for i in 0 ... glyphCount {
            segment.Records[i] = HbGpuTextInstanceRecord{
                transform_m00: 1.0F,
                transform_m11: 1.0F,
                glyphBounds_x: 0.0F,
                glyphBounds_y: 0.0F,
                glyphBounds_z: 10.0F,
                glyphBounds_w: 12.0F,
                foreground_w: 1.0F,
            }
        }
        return segment
    }

    @Fact
    func DescriptorLifetimeSurvivesCompactingGc() {
        descriptorValid = true
        descriptorAllocations = 0
        let dispatch = VkDeviceDispatch{
            vkCreateDescriptorSetLayout: cast[
                unmanaged[Cdecl](
                    VkDevice,
                    *VkDescriptorSetLayoutCreateInfo,
                    *VkAllocationCallbacks,
                    *VkDescriptorSetLayout
                ) -> int32
            ](nint(&MockCreateDescriptorSetLayout)),
            vkDestroyDescriptorSetLayout: cast[
                unmanaged[Cdecl](VkDevice, VkDescriptorSetLayout, *VkAllocationCallbacks) -> void
            ](nint(&MockDestroyDescriptorSetLayout)),
            vkCreateDescriptorPool: cast[
                unmanaged[Cdecl](
                    VkDevice,
                    *VkDescriptorPoolCreateInfo,
                    *VkAllocationCallbacks,
                    *VkDescriptorPool
                ) -> int32
            ](nint(&MockCreateDescriptorPool)),
            vkDestroyDescriptorPool: cast[unmanaged[Cdecl](VkDevice, VkDescriptorPool, *VkAllocationCallbacks) -> void](
                nint(&MockDestroyDescriptorPool)
            ),
            vkAllocateDescriptorSets: cast[
                unmanaged[Cdecl](VkDevice, *VkDescriptorSetAllocateInfo, *VkDescriptorSet) -> int32
            ](nint(&MockAllocateDescriptorSets)),
            vkCreateSampler: cast[
                unmanaged[Cdecl](VkDevice, *VkSamplerCreateInfo, *VkAllocationCallbacks, *VkSampler) -> int32
            ](nint(&MockCreateSampler)),
            vkDestroySampler: cast[unmanaged[Cdecl](VkDevice, VkSampler, *VkAllocationCallbacks) -> void](
                nint(&MockDestroySampler)
            ),
        }
        let memory = VkPhysicalDeviceMemoryProperties{
            memoryTypeCount: 1u,
            memoryTypes_0: VkMemoryType{propertyFlags: VkConstants.VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT},
            memoryHeapCount: 1u,
            memoryHeaps_0: VkMemoryHeap{size: 16777216uL, flags: 1u},
        }
        let budget = VulkanMemoryBudgetState(VkPhysicalDevice(nint(1)), VkInstanceDispatch{}, 1u, false)
        using let allocator = VulkanMemoryAllocator(VkDevice(nint(1)), dispatch, memory, 1u, 1uL, 1uL, budget, nil)
        using let resources = VulkanImageResources(
            VkDevice(nint(1)),
            dispatch,
            allocator,
            256,
            256,
            4096,
            4096,
            16,
            nil,
            1,
            nil
        )
        Assert.Equal(1, descriptorAllocations)
    }

    @Fact
    func UploadRingGrowthAndCancelCollect() {
        using let ring = VulkanUploadRing(64uL, 1, 1uL)
        let first = ring.Reserve(ResourceId{Kind: SceneResourceKind.Image, LogicalId: 1uL, Version: 1uL}, 1uL, 8uL, 1uL)
        let second = ring.Reserve(
            ResourceId{Kind: SceneResourceKind.Image, LogicalId: 2uL, Version: 1uL},
            1uL,
            8uL,
            1uL
        )
        let third = ring.Reserve(ResourceId{Kind: SceneResourceKind.Image, LogicalId: 3uL, Version: 1uL}, 1uL, 8uL, 1uL)
        Assert.True(first.Succeeded && second.Succeeded && third.Succeeded)
        Assert.Equal(3, ring.Stats.ActiveRanges)
        Assert.Equal(24uL, ring.Stats.UsedBytes)
        Assert.True(ring.Cancel(first) && ring.Cancel(second) && ring.Cancel(third))
        Assert.Equal(3, ring.Collect(0uL))
        Assert.Equal(0, ring.Stats.ActiveRanges)
        Assert.Equal(0uL, ring.Stats.UsedBytes)
    }

    @Fact
    func SceneFramePathDeduplicationAndReset() {
        let makePath = (index int32) ->
        VectorPath.Parse(
            "M $index 0 L ${index + 1} 20 L ${index + 2} 0 Z",
            ElementRect{X: 0, Y: 0, Width: 100, Height: 100}
        )
        let retained = [12]PathBandEncoding
        for index in 0 ... retained.Length {
            retained[index] = PathBandEncoder.EnsureEncoded(makePath(index))!!
        }
        let frame = SceneFrame(16)
        let firstOffset = frame.GetOrAddPath(retained[0])
        Assert.Equal(0u, firstOffset)
        Assert.Equal(0u, frame.GetOrAddPath(retained[0]))
        Assert.Equal(1, frame.PathCount)
        Assert.Equal(uint32(retained[0].WordCount), frame.PathWordCount)
        frame.Reset()
        Assert.Equal(0, frame.PathCount)
        Assert.Equal(0u, frame.PathWordCount)

        for f in 0 ... 6 {
            frame.Reset()
            for marker in 0 ... 4 {
                let fresh = PathBandEncoder.EnsureEncoded(makePath(20 + f * 4 + marker))!!
                let _ = frame.GetOrAddPath(fresh)
            }
            for enc in retained {
                Assert.Equal(frame.GetOrAddPath(enc), frame.GetOrAddPath(enc))
            }
            Assert.Equal(16, frame.PathCount)
        }
    }

    @Fact
    func PresentationRetirementTracksInFlightSlots() {
        let retirement = VulkanPresentationRetirement(4u, 2u)
        let completed = retirement.RecordPresent(1uL, 0u)
        retirement.CompletePresent(completed)
        Assert.False(retirement.TryBindPriorSameImageToCompletion(1uL, 0u, 0u, 1uL))
        let _ = retirement.RecordPresent(1uL, 0u)
        Assert.True(retirement.TryBindPriorSameImageToCompletion(1uL, 0u, 1u, 2uL))
        Assert.False(retirement.TryBindPriorSameImageToCompletion(1uL, 0u, 1u, 2uL))
        Assert.Equal(1, retirement.CollectCompleted(1u, 2uL))
    }

    @Fact
    func FlushMetricsAndScissorTableRetentionAndTimelineRollback() {
        let created = OffscreenRenderSession.Create()
        Assert.Equal(OffscreenRenderStatus.Success, created.Status)
        using let session = created.Session!!
        let runtime = VulkanSharedRuntime.TryAcquire()!!
        try {
            // Timeline validation rollback: throwing validation callback leaves FIFO serial and mailbox idle.
            let device = runtime.Runtime.Device
            let dispatch = runtime.Runtime.Dispatch
            let allocator = runtime.Runtime.MemoryAllocator
            let worker = runtime.Runtime.QueueWorker
            let mailbox = worker.CreateMailbox(nil)
            let serialBefore = worker.LastEnqueuedGraphicsSubmissionSerial
            mailbox.PrepareSubmit(VkCommandBuffer.Null, VkSemaphore.Null, VkSemaphore.Null)
            Assert.True(mailbox.BeginSubmit())
            var threw = false
            try {
                let _ = runtime.Runtime.EnqueueGraphicsSubmission(
                    mailbox,
                    (serial uint64) -> {
                        throw InvalidOperationException("timeline validation probe")
                    }
                )
            } catch (InvalidOperationException) {
                threw = true
            }
            Assert.True(threw)
            Assert.Equal(VulkanQueueMailboxPhase.Idle, mailbox.Phase)
            Assert.Equal(serialBefore, worker.LastEnqueuedGraphicsSubmissionSerial)
            Assert.Equal(0uL, mailbox.SubmitSerial)

            // Scissor table retention: identical frame retains, modified radius invalidates, 40 chains supported.
            let makeFrame = (radius float32) -> {
                let frame = SceneFrame(64)
                frame.Reset()
                frame.BeginChunk(1uL, 1uL, ConservativeBounds{X: 0.0F, Y: 0.0F, Width: 256.0F, Height: 256.0F}, true)
                for i in 0 ... 40 {
                    let maskIdx = frame.AddClipMask(
                        ClipMaskRecord{
                            Bounds: ConservativeBounds{X: float32(i * 4), Y: 8.0F, Width: 32.0F, Height: 32.0F},
                            ScaleX: 1.0F,
                            ScaleY: 1.0F,
                            TransformIndex: -1,
                            ContentKey: uint64(i + 1),
                            AnalyticBox: true,
                            RadiusTopLeft: radius,
                            RadiusTopRight: radius,
                            RadiusBottomRight: radius,
                            RadiusBottomLeft: radius,
                        }
                    )
                    let _ = frame.AddClipChain(
                        ClipChainRecord{
                            ParentIndex: 0,
                            MaskIndex: maskIdx,
                            Depth: 1,
                            Flags: 0u,
                            ContentKey: uint64(i + 100),
                        }
                    )
                }
                frame.EndChunk()
                return frame
            }
            using let table = VulkanScissorTable(
                device,
                dispatch,
                allocator,
                runtime.Runtime.PrimitiveState.ClipDescriptorSetLayout,
                runtime.Runtime.MaxStorageBufferRange,
                2,
                nil
            )
            var cmd = VkCommandBuffer.Null
            let commandAlloc = VulkanCommandFactory.CreatePoolAndAllocate(
                device,
                dispatch,
                nil,
                runtime.Runtime.GraphicsFamilyIndex,
                uint32(VkConstants.VK_COMMAND_POOL_CREATE_RESET_COMMAND_BUFFER_BIT),
                VkConstants.VK_COMMAND_BUFFER_LEVEL_PRIMARY,
                1u,
                &cmd
            )
            var beginInfo = VkCommandBufferBeginInfo{
                sType: VkConstants.VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO,
                flags: uint32(VkConstants.VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT),
            }
            try {
                let frameA = makeFrame(1.0F)
                table.BeginBuild(frameA, VkBuffer.Null, 0uL, 0, 0uL)
                for chainId in 1 ... frameA.ClipChainCount {
                    let _ = table.ResolveChainId(
                        -1,
                        chainId,
                        0.0F,
                        0.0F,
                        VkExtent2D{width: 256u, height: 256u},
                        VkExtent2D{width: 256u, height: 256u}
                    )
                }
                let first = table.FinishPrepare(nil, 1.0F, 1.0F)
                let _ = dispatch.vkBeginCommandBuffer(cmd, &beginInfo)
                table.Record(cmd)
                let _ = dispatch.vkEndCommandBuffer(cmd)
                table.MarkSubmitted(0, 1uL)
                let _ = dispatch.vkResetCommandBuffer(cmd, 0u)

                table.BeginBuild(frameA, VkBuffer.Null, 0uL, 0, 1uL)
                let second = table.FinishPrepare(nil, 1.0F, 1.0F)
                let _ = dispatch.vkBeginCommandBuffer(cmd, &beginInfo)
                table.Record(cmd)
                let _ = dispatch.vkEndCommandBuffer(cmd)
                table.MarkSubmitted(0, 2uL)
                let _ = dispatch.vkResetCommandBuffer(cmd, 0u)

                let frameB = makeFrame(6.0F)
                table.BeginBuild(frameB, VkBuffer.Null, 0uL, 0, 2uL)
                let third = table.FinishPrepare(nil, 1.0F, 1.0F)
                let _ = dispatch.vkBeginCommandBuffer(cmd, &beginInfo)
                table.Record(cmd)
                let _ = dispatch.vkEndCommandBuffer(cmd)
                table.MarkSubmitted(0, 3uL)
                table.Collect(3uL)

                Assert.False(first.Retained)
                Assert.True(second.Retained)
                Assert.False(third.Retained)
                Assert.Equal(40, second.MaskCount)
                Assert.True(second.RecordCount >= 40)
            } finally {
                dispatch.vkDestroyCommandPool(device, commandAlloc.Pool, nil)
            }
        } finally {
            runtime.Release()
        }
    }

    @Fact
    func EmbeddedShaderDigestsMatchContent() {
        Assert.Equal(32, VulkanShaderAssets.Read("shaders.sha256").Length)
        Assert.DoesNotContain(
            "Goo.Vulkan.Shaders.shader-manifest.json",
            typeof(Window).Assembly.GetManifestResourceNames()
        )
        for name in[]string{"backdrop_blur.goo-effect", "filtered_backdrop.goo-effect"} {
            let program = ShaderEffectProgram.LoadEmbedded(name)
            Assert.True(SHA256.HashData(program.VulkanSpirv).AsSpan().SequenceEqual(program.VulkanSpirvDigest.AsSpan()))
        }
    }

    @Fact
    func ShaderSourcesMatchManifest() {
        var root = DirectoryInfo(AppContext.BaseDirectory)
        while !File.Exists(Path.Combine(root.FullName, "Goo/Shaders/Vulkan/shader-manifest.json")) {
            root = root.Parent ?? throw DirectoryNotFoundException("Goo repository root not found")
        }
        using let manifest = JsonDocument.Parse(
            File.ReadAllBytes(Path.Combine(root.FullName, "Goo/Shaders/Vulkan/shader-manifest.json"))
        )
        for shader in manifest.RootElement.GetProperty("shaders").EnumerateArray() {
            let source = shader.GetProperty("source").GetString()!!
            if !source.EndsWith(".slang", StringComparison.Ordinal) {
                continue
            }
            let actual = ShaderSourceDigest.Compute(Path.Combine(root.FullName, "Goo/Shaders/Vulkan/Source", source))
            Assert.True(
                actual == shader.GetProperty("sourceSha256").GetString(),
                "Stale shader: $source. Regenerate: dotnet run --project tools/Goo.ShaderGen -c Release -- generate"
            )
        }
    }
}

internal class OcclusionShadowCell : Cell {
    protected override func Build() Blob -> Container(){
        .Width: 400.0,
        .Height: 400.0,
        .BackgroundColor: Color.Hex(0xFF0000),
        Container{
            Position: PositionType.Absolute,
            Left: 70.0,
            Top: 70.0,
            Width: 260.0,
            Height: 260.0,
            BackgroundColor: Color.Hex(0x00FF00),
        },
        Container{
            Position: PositionType.Absolute,
            Left: 50.0,
            Top: 50.0,
            Width: 300.0,
            Height: 300.0,
            BorderRadius: 12.0,
            BackgroundColor: Color.Hex(0x102030),
            BoxShadow: BoxShadow{
                OffsetX: 0,
                OffsetY: 0,
                Blur: 12,
                Spread: 0,
                Color: Color.FromNormalized(0.0F, 0.0F, 0.0F, 0.8F),
            },
        },
    }
}
