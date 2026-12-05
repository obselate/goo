import Goo
import System
import System.Runtime.CompilerServices
import System.Runtime.InteropServices
import System.Text
import Xunit

unsafe class VulkanBootstrapAndScissorTests {
  shared {
    @UnmanagedCallersOnly(CallConvs = []Type{typeof(CallConvCdecl)})
    private func MockMemoryProperties2(device VkPhysicalDevice, props *VkPhysicalDeviceMemoryProperties2) {
      let _ = device
      if props -> pNext != nil {
        let basePtr = nint(props -> pNext)
        let budgetPtr = *uint64(basePtr + Marshal.OffsetOf[VkPhysicalDeviceMemoryBudgetPropertiesEXT]("heapBudget"))
        let usagePtr = *uint64(basePtr + Marshal.OffsetOf[VkPhysicalDeviceMemoryBudgetPropertiesEXT]("heapUsage"))
        budgetPtr[0] = 0uL
        usagePtr[0] = 4096uL
        budgetPtr[1] = 0uL
        usagePtr[1] = 0uL
      }
    }
  }

  @Fact
  func MemoryTypeSelectionSkipsLazyAndBarHeapsAndRespectsExhaustedBudget() {
    let memProps = VkPhysicalDeviceMemoryProperties{
      memoryTypeCount: 3u,
      memoryTypes_0: VkMemoryType{
        propertyFlags: uint32(VkConstants.VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT) | uint32(VkConstants.VK_MEMORY_PROPERTY_LAZILY_ALLOCATED_BIT),
        heapIndex: 0u,
      },
      memoryTypes_1: VkMemoryType{
        propertyFlags: uint32(VkConstants.VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT) | uint32(VkConstants.VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT) | uint32(VkConstants.VK_MEMORY_PROPERTY_HOST_COHERENT_BIT),
        heapIndex: 1u,
      },
      memoryTypes_2: VkMemoryType{
        propertyFlags: uint32(VkConstants.VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT),
        heapIndex: 2u,
      },
      memoryHeapCount: 3u,
      memoryHeaps_0: VkMemoryHeap{ size: 8589934592uL, flags: 1u },
      memoryHeaps_1: VkMemoryHeap{ size: 268435456uL, flags: 1u },
      memoryHeaps_2: VkMemoryHeap{ size: 8589934592uL, flags: 1u },
    }
    let instanceDispatch = VkInstanceDispatch{
      vkGetPhysicalDeviceMemoryProperties2: cast[unmanaged[Cdecl](VkPhysicalDevice, *VkPhysicalDeviceMemoryProperties2) -> void](nint(&MockMemoryProperties2)),
    }
    let budget = VulkanMemoryBudgetState(VkPhysicalDevice(nint(1)), instanceDispatch, 3u, true)
    using let allocator = VulkanMemoryAllocator(VkDevice(nint(1)), VkDeviceDispatch{}, memProps, 64u, 64uL, 64uL, budget, nil)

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
    for i in 0 ... bytes.Length { dst[i] = bytes[i] }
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
      frame.BeginChunk(1uL, 1uL, ConservativeBounds{ X: 0.0F, Y: 0.0F, Width: 400.0F, Height: 400.0F }, true)
      var rectParent = -1
      for i in 0 ... 14 {
        rectParent = frame.AddRectClipBegin(RectClipRecord{
          ParentIndex: rectParent,
          TransformIndex: -1,
          Bounds: ConservativeBounds{ X: float32(i * 4), Y: float32(i * 4), Width: 300.0F, Height: 300.0F },
        })
      }
      var roundedParent = 0
      for i in 0 ... 8 {
        let maskIdx = frame.AddClipMask(ClipMaskRecord{
          StableId: uint64(i + 1),
          Bounds: ConservativeBounds{ X: float32(i * 2), Y: float32(i * 2), Width: 200.0F, Height: 200.0F },
          ScaleX: 1.0F, ScaleY: 1.0F, TransformIndex: -1, ContentKey: uint64(i + 1),
          AnalyticBox: true, RadiusTopLeft: 8.0F, RadiusTopRight: 8.0F, RadiusBottomRight: 8.0F, RadiusBottomLeft: 8.0F,
        })
        roundedParent = frame.AddClipChain(ClipChainRecord{
          StableId: uint64(i + 100), ParentIndex: roundedParent, MaskIndex: maskIdx, Depth: i + 1, Flags: 0u, ContentKey: uint64(i + 100),
        })
      }
      let rotIdx = frame.AddTransform(TransformRecord{ A: 0.8F, B: 0.6F, C: -0.6F, D: 0.8F, ParentIndex: -1 })
      var rotParent = -1
      for i in 0 ... 4 {
        rotParent = frame.AddRectClipBegin(RectClipRecord{
          ParentIndex: rotParent,
          TransformIndex: rotIdx,
          Bounds: ConservativeBounds{ X: 10.0F, Y: 10.0F, Width: 200.0F, Height: 200.0F },
        })
      }
      frame.EndChunk()

      let ext = VkExtent2D{ width: 400u, height: 400u }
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
}
