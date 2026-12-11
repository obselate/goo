package Goo

import System
import System.Collections.Generic

internal data struct VulkanColorGlyphKey(ProviderId int32, GlyphId uint32, Ppem int32) { }
internal struct VulkanColorGlyphShelf {
  internal var Y uint32
  internal var Height uint32
  internal var NextX uint32

  internal init(y uint32, height uint32, nextX uint32) {
    Y = y
    Height = height
    NextX = nextX
  }
}
internal data struct VulkanColorGlyphSlot(
  PageIndex int32, X uint32, Y uint32, ShelfIndex int32, PrevShelfX uint32, OpenedNewShelf bool, PrevShelfCursorY uint32
) { }
internal data struct VulkanColorGlyphDirtyUpload(
  Slot VulkanColorGlyphSlot, StagingIndex int32, StagingOffset VkDeviceSize, Width uint32, Height uint32, Key VulkanColorGlyphKey
) { }

internal data struct VulkanColorGlyphPlacement {
  var PageIndex int32
  var ImageId ResourceId
  var SamplerId ResourceId
  var AtlasGeneration uint64
  var PixelWidth uint32
  var PixelHeight uint32
  var ContentX uint32
  var ContentY uint32
  var ContentWidth uint32
  var ContentHeight uint32
  var SourceX float32
  var SourceY float32
  var SourceWidth float32
  var SourceHeight float32
  var Extents VulkanTextGlyphExtents
  var Scale int32
  var Valid bool
}

internal sealed class VulkanColorGlyphStagingChunk {
  internal var Buffer VkBuffer = VkBuffer.Null
  internal var Allocation VulkanMemoryAllocation?
  internal var Mapped nint
  internal var Capacity VkDeviceSize
  internal var Used VkDeviceSize
  internal var UploadCommandBuffer VkCommandBuffer = VkCommandBuffer.Null
  internal var SubmissionSerial uint64
  internal var Pending bool
  internal var Recorded bool
  internal var FlushPrepared bool
  internal var Submitted bool

  internal prop HasFreeRange bool { get -> !Submitted && !Recorded }

  internal func ResetState() {
    Pending = false
    Recorded = false
    FlushPrepared = false
    Submitted = false
    SubmissionSerial = 0uL
    UploadCommandBuffer = VkCommandBuffer.Null
    Used = 0uL
  }
}

internal sealed class VulkanColorGlyphAtlasPage {
  internal var PageIndex int32
  internal var Width uint32
  internal var Height uint32
  internal var Image VkImage = VkImage.Null
  internal var ImageView VkImageView = VkImageView.Null
  internal var Allocation VulkanMemoryAllocation?
  internal var ImageId ResourceId
  internal var SamplerId ResourceId
  internal var Registered bool
  internal var ImageLayout VkImageLayout = VkConstants.VK_IMAGE_LAYOUT_UNDEFINED
  internal var ShelfCursorY uint32
  internal let Shelves List[VulkanColorGlyphShelf] = List[VulkanColorGlyphShelf](8)
  internal let Keys List[VulkanColorGlyphKey] = List[VulkanColorGlyphKey](32)
  internal var GlyphCount int32
  internal var LastUseSerial uint64
  internal var LastTouch uint64
  internal var Active bool
  internal var ProtectedInBatch bool
  internal var PendingUploadCount int32
  internal var CpuMirror SoftwareImage?

  internal func Reset(slot int32, width uint32, height uint32, touch uint64) {
    ClearAfterRetire()
    PageIndex = slot
    Width = width
    Height = height
    ImageLayout = VkConstants.VK_IMAGE_LAYOUT_UNDEFINED
    LastUseSerial = 0uL
    LastTouch = touch
  }

  internal func ClearAfterRetire() {
    Image = VkImage.Null
    ImageView = VkImageView.Null
    Allocation = nil
    ImageId = ResourceId{}
    SamplerId = ResourceId{}
    CpuMirror = nil
    Active = false
    ProtectedInBatch = false
    PendingUploadCount = 0
    GlyphCount = 0
    ShelfCursorY = 0u
    Keys.Clear()
    Shelves.Clear()
  }
}

internal unsafe sealed class VulkanColorGlyphAtlas : IVulkanFrameResource {
  internal const DefaultPageWidth uint32 = 1024u
  internal const DefaultPageHeight uint32 = 1024u
  internal const MaxPageWidth uint32 = 2048u
  internal const MaxPageHeight uint32 = 2048u
  internal const PaddingPixels uint32 = 1u
  internal const DefaultBudgetBytes VkDeviceSize = 67108864uL
  private const DefaultStagingChunkBytes VkDeviceSize = 1048576uL
  private const StagingOffsetAlignment VkDeviceSize = 16uL
  private const ShelfHeightQuantum uint32 = 8u
  private const OfflineImageIdBase uint64 = 0x8000000000000000uL

  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let allocator VulkanMemoryAllocator
  private let imageResources VulkanImageResources?
  private let identityRegistry VulkanImageIdentityRegistry?
  private let objectAccounting VulkanObjectAccounting?
  private let pageWidth uint32
  private let pageHeight uint32
  private let budgetBytes VkDeviceSize
  private let maxPages int32
  private let deferUploads bool = true
  private let glyphs Dictionary[VulkanColorGlyphKey, VulkanColorGlyphPlacement] = Dictionary[VulkanColorGlyphKey, VulkanColorGlyphPlacement]()
  private let pages List[VulkanColorGlyphAtlasPage] = List[VulkanColorGlyphAtlasPage]()
  private let pageByLogicalId Dictionary[uint64, int32] = Dictionary[uint64, int32]()
  private let stagingChunks List[VulkanColorGlyphStagingChunk] = List[VulkanColorGlyphStagingChunk]()
  private let pendingUploads List[VulkanColorGlyphDirtyUpload] = List[VulkanColorGlyphDirtyUpload]()
  private let dirtyPageIndices List[int32] = List[int32]()
  private var barrierScratch []VkImageMemoryBarrier2 = Array.Empty[VkImageMemoryBarrier2]()
  private var copyScratch []VkBufferImageCopy = Array.Empty[VkBufferImageCopy]()
  private var nextOfflineLogicalId uint64 = OfflineImageIdBase + 1uL
  private var nextVersion uint64 = 1uL
  private var nextTouch uint64 = 1uL
  private var atlasGeneration uint64 = 1uL
  private var currentPageIndex int32 = -1
  private var activePageCount int32
  private var residentByteSize VkDeviceSize
  private var completedSerial uint64
  private var evictionCount uint64
  private var disposed bool
  private var deviceLost bool

  internal prop ActivePageCount int32 { get -> activePageCount }
  internal prop CachedGlyphCount int32 { get -> glyphs.Count }
  internal prop EvictionCount uint64 { get -> evictionCount }
  internal prop ResidentByteSize VkDeviceSize { get -> residentByteSize }
  internal prop PendingUploadCount int32 { get -> pendingUploads.Count }
  internal prop AtlasGeneration uint64 { get -> atlasGeneration }

  internal init(
    nativePageWidth uint32 = DefaultPageWidth, nativePageHeight uint32 = DefaultPageHeight,
    nativeMaxPages int32 = 16, nativeBudgetBytes VkDeviceSize = DefaultBudgetBytes,
    deferOfflineUploads bool = true
  ) {
    ValidatePageDimensions(nativePageWidth, nativePageHeight)
    if nativeMaxPages <= 0 { throw ArgumentOutOfRangeException("nativeMaxPages") }
    pageWidth = nativePageWidth
    pageHeight = nativePageHeight
    deferUploads = deferOfflineUploads
    maxPages = nativeMaxPages
    budgetBytes = Math.Max(nativeBudgetBytes, VkDeviceSize(nativePageWidth) * VkDeviceSize(nativePageHeight) * 4uL)
  }

  internal init(
    nativeDevice VkDevice, nativeDispatch VkDeviceDispatch, nativeAllocator VulkanMemoryAllocator,
    nativeImageResources VulkanImageResources?, nativeIdentityRegistry VulkanImageIdentityRegistry?,
    nativeGeneration uint64, nativeObjectAccounting VulkanObjectAccounting?, nativeDiagnostics VulkanDiagnostics?,
    nativePageWidth uint32 = DefaultPageWidth, nativePageHeight uint32 = DefaultPageHeight,
    nativeBudgetBytes VkDeviceSize = DefaultBudgetBytes
  ) {
    if nativeDevice == VkDevice.Null { throw ArgumentException("Vulkan device is null", "nativeDevice") }
    if nativeGeneration == 0uL { throw ArgumentOutOfRangeException("nativeGeneration") }
    ValidatePageDimensions(nativePageWidth, nativePageHeight)
    let _ = nativeDiagnostics
    device = nativeDevice
    dispatch = nativeDispatch
    allocator = nativeAllocator
    imageResources = nativeImageResources
    identityRegistry = nativeIdentityRegistry
    objectAccounting = nativeObjectAccounting
    pageWidth = nativePageWidth
    pageHeight = nativePageHeight
    let singlePageBytes = VkDeviceSize(nativePageWidth) * VkDeviceSize(nativePageHeight) * 4uL
    budgetBytes = Math.Max(nativeBudgetBytes, singlePageBytes)
    maxPages = Math.Max(1, int32(budgetBytes / singlePageBytes))
  }

  shared {
    private func ValidatePageDimensions(width uint32, height uint32) {
      if width < 8u || height < 8u || width > MaxPageWidth || height > MaxPageHeight {
        throw ArgumentOutOfRangeException("pageSize")
      }
    }

    internal func PremultiplyRgba(rgba []uint8, width int32, height int32) []uint8 {
      if width <= 0 || height <= 0 || int64(width) * int64(height) * 4L > int64(rgba.Length) {
        throw ArgumentOutOfRangeException("width")
      }
      let total = width * height * 4
    let result = [total]uint8
    var i int32 = 0
    while i < total {
      let a = uint32(rgba[i + 3])
      if a == 255u {
        Array.Copy(rgba, i, result, i, 4)
      } else if a > 0u {
        result[i] = uint8((uint32(rgba[i]) * a + 127u) / 255u)
        result[i + 1] = uint8((uint32(rgba[i + 1]) * a + 127u) / 255u)
        result[i + 2] = uint8((uint32(rgba[i + 2]) * a + 127u) / 255u)
        result[i + 3] = uint8(a)
      }
      i += 4
    }
    return result
    }

    private func ResamplePremultipliedRgba(source []uint8, srcW int32, srcH int32, dstW int32, dstH int32) []uint8 {
      let output = [dstW * dstH * 4]uint8
      for y in 0 ... dstH {
        let sy = Math.Min(int32((int64(y) * int64(srcH)) / int64(dstH)), srcH - 1)
        for x in 0 ... dstW {
          let sx = Math.Min(int32((int64(x) * int64(srcW)) / int64(dstW)), srcW - 1)
          Array.Copy(source, (sy * srcW + sx) * 4, output, (y * dstW + x) * 4, 4)
        }
      }
      return output
    }
  }

  internal func BeginCompile(nativeCompletedSerial uint64) {
    if disposed || deviceLost { return }
    if nativeCompletedSerial > completedSerial { completedSerial = nativeCompletedSerial }
    for i in 0 ... pages.Count { if pages[i].Active { pages[i].ProtectedInBatch = false } }
  }

  internal func IsPlacementResident(placement VulkanColorGlyphPlacement) bool {
    if disposed || deviceLost || !placement.Valid || placement.PageIndex < 0 || placement.PageIndex >= pages.Count { return false }
    let page = pages[placement.PageIndex]
    return page.Active && page.ImageId.IsValid
      && page.ImageId.LogicalId == placement.ImageId.LogicalId
      && page.ImageId.Version == placement.ImageId.Version
  }

  internal func TouchPage(imageId ResourceId) {
    if disposed || deviceLost || !imageId.IsValid { return }
    if pageByLogicalId.TryGetValue(imageId.LogicalId, out var index) && index >= 0 && index < pages.Count {
      let page = pages[index]
      if page.Active && page.ImageId.Version == imageId.Version {
        page.ProtectedInBatch = true
        page.LastTouch = nextTouch
        nextTouch++
      }
    }
  }

  internal func TryGetCachedPlacement(
    family string, provider VulkanTextProvider, glyphId uint32, ppem int32,
    out placement VulkanColorGlyphPlacement
  ) bool {
    let _ = family
    placement = VulkanColorGlyphPlacement{}
    if disposed || deviceLost || provider == nil { return false }
    let key = VulkanColorGlyphKey(provider.ProviderId, glyphId, ppem)
    if glyphs.TryGetValue(key, out var cached) && IsPlacementResident(cached) {
      let page = pages[cached.PageIndex]
      page.LastTouch = nextTouch
      nextTouch++
      page.ProtectedInBatch = true
      placement = cached
      return true
    }
    return false
  }

  internal func TryAcquireGlyph(
    family string, provider VulkanTextProvider, glyphId uint32, ppem int32,
    pixelWidth int32, pixelHeight int32, premultipliedRgba []uint8,
    extents VulkanTextGlyphExtents, scale int32, out placement VulkanColorGlyphPlacement
  ) bool {
    if TryGetCachedPlacement(family, provider, glyphId, ppem, out placement) { return true }
    if disposed || deviceLost || provider == nil || pixelWidth <= 0 || pixelHeight <= 0
      || int64(pixelWidth) * int64(pixelHeight) * 4L > int64(premultipliedRgba.Length) { return false }
    var uploadPixels = premultipliedRgba
    var contentW = uint32(pixelWidth)
    var contentH = uint32(pixelHeight)
    let maxW = pageWidth - PaddingPixels * 2u
    let maxH = pageHeight - PaddingPixels * 2u
    if contentW > maxW || contentH > maxH {
      if contentW > maxW {
        contentH = Math.Max(1u, uint32(uint64(contentH) * uint64(maxW) / uint64(contentW)))
        contentW = maxW
      }
      if contentH > maxH {
        contentW = Math.Max(1u, uint32(uint64(contentW) * uint64(maxH) / uint64(contentH)))
        contentH = maxH
      }
      uploadPixels = ResamplePremultipliedRgba(premultipliedRgba, pixelWidth, pixelHeight, int32(contentW), int32(contentH))
    }
    let key = VulkanColorGlyphKey(provider.ProviderId, glyphId, ppem)
    let paddedW = contentW + PaddingPixels * 2u
    let paddedH = contentH + PaddingPixels * 2u
    if !TryPlaceGlyph(paddedW, paddedH, out var slot) { return false }
    let page = pages[slot.PageIndex]
    if !StagePaddedSubRect(page, key, slot, paddedW, paddedH, contentW, contentH, uploadPixels) {
      RollbackShelfPlacement(page, slot)
      return false
    }
    page.GlyphCount++
    page.LastTouch = nextTouch
    nextTouch++
    page.ProtectedInBatch = true
    currentPageIndex = slot.PageIndex
    let cx = slot.X + PaddingPixels
    let cy = slot.Y + PaddingPixels
    placement = VulkanColorGlyphPlacement{
      PageIndex: slot.PageIndex, ImageId: page.ImageId, SamplerId: page.SamplerId, AtlasGeneration: atlasGeneration,
      PixelWidth: contentW, PixelHeight: contentH, ContentX: cx, ContentY: cy, ContentWidth: contentW, ContentHeight: contentH,
      SourceX: float32(cx) / float32(page.Width), SourceY: float32(cy) / float32(page.Height),
      SourceWidth: float32(contentW) / float32(page.Width), SourceHeight: float32(contentH) / float32(page.Height),
      Extents: extents, Scale: scale, Valid: true,
    }
    glyphs[key] = placement
    page.Keys.Add(key)
    return true
  }

  internal func LookupOfflineImage(id ResourceId) SoftwareImage? {
    if id.LogicalId < OfflineImageIdBase { return nil }
    if pageByLogicalId.TryGetValue(id.LogicalId, out var index) && index >= 0 && index < pages.Count {
      let page = pages[index]
      if page.Active && page.ImageId.Version == id.Version { return page.CpuMirror }
    }
    return nil
  }

  internal func LookupOfflineGlyphCount(id ResourceId) int32 {
    if id.LogicalId < OfflineImageIdBase { return 0 }
    if pageByLogicalId.TryGetValue(id.LogicalId, out var index) && index >= 0 && index < pages.Count {
      let page = pages[index]
      if page.Active && page.ImageId.Version == id.Version { return page.GlyphCount }
    }
    return 0
  }

  internal func ReadOfflinePixelRgba(pageIndex int32, x uint32, y uint32) uint32 {
    if pageIndex < 0 || pageIndex >= pages.Count { throw ArgumentOutOfRangeException("pageIndex") }
    let page = pages[pageIndex]
    guard let mirror = page.CpuMirror else {
      throw InvalidOperationException("Color glyph atlas page does not have CPU mirror bytes")
    }
    if x >= page.Width || y >= page.Height { throw ArgumentOutOfRangeException("x") }
    let pixel = mirror.Levels[0].Pixels[int32(y * page.Width + x)]
    return (pixel & 0xff00ff00u) | ((pixel & 0xff0000u) >> 16) | ((pixel & 255u) << 16)
  }

  internal func MarkUsed(submissionSerial uint64) {
    if disposed || deviceLost || submissionSerial == 0uL { return }
    for i in 0 ... pages.Count {
      let page = pages[i]
      if page.Active && page.ProtectedInBatch {
        if submissionSerial > page.LastUseSerial { page.LastUseSerial = submissionSerial }
        page.LastTouch = nextTouch
        nextTouch++
      }
    }
  }

  internal func RecordUploads(commandBuffer VkCommandBuffer) {
    if disposed || deviceLost || commandBuffer == VkCommandBuffer.Null || pendingUploads.Count == 0 { return }
    if device == VkDevice.Null {
      for i in 0 ... pages.Count { pages[i].PendingUploadCount = 0 }
      pendingUploads.Clear()
      return
    }
    let pipelineBarrier = dispatch.vkCmdPipelineBarrier2
    let copyBufferToImage = dispatch.vkCmdCopyBufferToImage
    dirtyPageIndices.Clear()
    for i in 0 ... pendingUploads.Count {
      let pageIdx = pendingUploads[i].Slot.PageIndex
      if !dirtyPageIndices.Contains(pageIdx) { dirtyPageIndices.Add(pageIdx) }
    }
    RecordPageTransitions(commandBuffer, pipelineBarrier, true)
    if copyScratch.Length < pendingUploads.Count { copyScratch = [pendingUploads.Count]VkBufferImageCopy }
    let subresource = VkImageSubresourceLayers{
      aspectMask: uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT), mipLevel: 0u, baseArrayLayer: 0u, layerCount: 1u,
    }
    for d in 0 ... dirtyPageIndices.Count {
      let pageIdx = dirtyPageIndices[d]
      let page = pages[pageIdx]
      if !page.Active || page.Image == VkImage.Null { continue }
      for c in 0 ... stagingChunks.Count {
        let chunk = stagingChunks[c]
        if chunk.Buffer == VkBuffer.Null { continue }
        var regionCount = 0
        for u in 0 ... pendingUploads.Count {
          let item = pendingUploads[u]
          if item.Slot.PageIndex != pageIdx || item.StagingIndex != c { continue }
          copyScratch[regionCount] = VkBufferImageCopy{
            bufferOffset: item.StagingOffset, bufferRowLength: item.Width, bufferImageHeight: item.Height,
            imageSubresource: subresource,
            imageOffset: VkOffset3D{ x: int32(item.Slot.X), y: int32(item.Slot.Y), z: 0 },
            imageExtent: VkExtent3D{ width: item.Width, height: item.Height, depth: 1u },
          }
          regionCount++
        }
        if regionCount > 0 {
          fixed copies *VkBufferImageCopy = copyScratch {
            copyBufferToImage(commandBuffer, chunk.Buffer, page.Image,
              VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, uint32(regionCount), copies)
          }
          chunk.UploadCommandBuffer = commandBuffer
          chunk.Recorded = true
        }
      }
      page.PendingUploadCount = 0
    }
    RecordPageTransitions(commandBuffer, pipelineBarrier, false)
    pendingUploads.Clear()
    dirtyPageIndices.Clear()
  }

  private func RecordPageTransitions(
    commandBuffer VkCommandBuffer,
    pipelineBarrier unmanaged[Cdecl](VkCommandBuffer, *VkDependencyInfo) -> void,
    toTransferDst bool
  ) {
    if barrierScratch.Length < dirtyPageIndices.Count { barrierScratch = [dirtyPageIndices.Count]VkImageMemoryBarrier2 }
    var count = 0
    for i in 0 ... dirtyPageIndices.Count {
      let page = pages[dirtyPageIndices[i]]
      if !page.Active || page.Image == VkImage.Null { continue }
      let oldLayout = toTransferDst ? page.ImageLayout : VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL
      let newLayout = toTransferDst ? VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL : VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL
      let fromUndef = toTransferDst && oldLayout == VkConstants.VK_IMAGE_LAYOUT_UNDEFINED
      barrierScratch[count] = VkImageMemoryBarrier2{
        sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER_2,
        srcStageMask: toTransferDst ? (fromUndef ? VkConstants.VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT : VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT) : VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT,
        srcAccessMask: toTransferDst ? (fromUndef ? 0uL : VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT) : VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT,
        dstStageMask: toTransferDst ? VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT : VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT,
        dstAccessMask: toTransferDst ? VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT : VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT,
        oldLayout: oldLayout, newLayout: newLayout,
        srcQueueFamilyIndex: VkConstants.VK_QUEUE_FAMILY_IGNORED, dstQueueFamilyIndex: VkConstants.VK_QUEUE_FAMILY_IGNORED,
        image: page.Image, subresourceRange: VulkanTransitions.ColorSubresourceRange(),
      }
      page.ImageLayout = newLayout
      count++
    }
    if count > 0 {
      fixed barriers *VkImageMemoryBarrier2 = barrierScratch {
        var dep = VkDependencyInfo{
          sType: VkConstants.VK_STRUCTURE_TYPE_DEPENDENCY_INFO,
          imageMemoryBarrierCount: uint32(count), pImageMemoryBarriers: barriers,
        }
        pipelineBarrier(commandBuffer, &dep)
      }
    }
  }

  internal func FlushBeforeSubmit() VkResult {
    if disposed || deviceLost || device == VkDevice.Null { return VkConstants.VK_SUCCESS }
    for i in 0 ... stagingChunks.Count {
      let chunk = stagingChunks[i]
      if chunk.Pending && !chunk.FlushPrepared && chunk.Used > 0uL {
        if let allocation = chunk.Allocation {
          let result = allocator.FlushBeforeSubmit(allocation, 0uL, chunk.Used)
          if result != VkConstants.VK_SUCCESS { return result }
        }
        chunk.FlushPrepared = true
      }
    }
    return VkConstants.VK_SUCCESS
  }

  internal func MarkSubmitted(commandBuffer VkCommandBuffer, submissionSerial uint64) {
    if disposed || deviceLost || submissionSerial == 0uL { return }
    for i in 0 ... stagingChunks.Count {
      let chunk = stagingChunks[i]
      if chunk.Pending && chunk.Recorded && !chunk.Submitted && chunk.UploadCommandBuffer == commandBuffer {
        chunk.Submitted = true
        chunk.SubmissionSerial = submissionSerial
      }
    }
    MarkUsed(submissionSerial)
  }

  internal func AbortUploads() {
    if disposed { return }
    for idx in 0 ... pendingUploads.Count {
      let item = pendingUploads[pendingUploads.Count - 1 - idx]
      let page = pages[item.Slot.PageIndex]
      if glyphs.Remove(item.Key) && page.GlyphCount > 0 { page.GlyphCount-- }
      if page.Keys.Count > 0 && page.Keys[page.Keys.Count - 1] == item.Key { page.Keys.RemoveAt(page.Keys.Count - 1) }
      else { page.Keys.Remove(item.Key) }
      RollbackShelfPlacement(page, item.Slot)
    }
    pendingUploads.Clear()
    dirtyPageIndices.Clear()
    for p in 0 ... pages.Count { pages[p].PendingUploadCount = 0 }
    for c in 0 ... stagingChunks.Count { if !stagingChunks[c].Submitted { stagingChunks[c].ResetState() } }
  }

  internal func Collect(nativeCompletedSerial uint64) bool {
    if disposed || deviceLost { return false }
    if nativeCompletedSerial > completedSerial { completedSerial = nativeCompletedSerial }
    var collected = false
    var idleCount = 0
    for idx in 0 ... stagingChunks.Count {
      let i = stagingChunks.Count - 1 - idx
      let chunk = stagingChunks[i]
      if chunk.Submitted && chunk.SubmissionSerial <= completedSerial {
        chunk.ResetState()
        collected = true
      }
      if !chunk.Pending && !chunk.Submitted && !chunk.Recorded {
        idleCount++
        if idleCount > 1 && device != VkDevice.Null {
          DestroyStagingChunk(chunk)
          stagingChunks.RemoveAt(i)
          collected = true
        }
      }
    }
    while residentByteSize > budgetBytes && TryEvictLruPage(completedSerial) { collected = true }
    return collected
  }

  internal func PublishCompletedUploads() { let _ = Collect(completedSerial) }

  private func TryPlaceGlyph(paddedW uint32, paddedH uint32, out slot VulkanColorGlyphSlot) bool {
    slot = VulkanColorGlyphSlot{}
    if currentPageIndex >= 0 && currentPageIndex < pages.Count && pages[currentPageIndex].Active
      && TryPlaceOnPageShelves(pages[currentPageIndex], paddedW, paddedH, out slot) { return true }
    for i in 0 ... pages.Count {
      if i != currentPageIndex && pages[i].Active && TryPlaceOnPageShelves(pages[i], paddedW, paddedH, out slot) { return true }
    }
    let singlePageBytes = VkDeviceSize(pageWidth) * VkDeviceSize(pageHeight) * 4uL
    while true {
      if activePageCount < maxPages && residentByteSize + singlePageBytes <= budgetBytes {
        if TryCreatePage(out let createdIndex) && TryPlaceOnPageShelves(pages[createdIndex], paddedW, paddedH, out slot) {
          return true
        }
        return false
      }
      if !TryEvictLruPage(completedSerial) { return false }
    }
  }

  private func TryPlaceOnPageShelves(page VulkanColorGlyphAtlasPage, paddedW uint32, paddedH uint32, out slot VulkanColorGlyphSlot) bool {
    slot = VulkanColorGlyphSlot{}
    if paddedW > page.Width || paddedH > page.Height { return false }
    var bestIndex = -1
    var bestWaste uint32 = uint32.MaxValue
    let maxAcceptableHeight = paddedH + Math.Max(ShelfHeightQuantum * 2u, paddedH / 2u)
    for i in 0 ... page.Shelves.Count {
      let shelf = page.Shelves[i]
      if shelf.Height >= paddedH && shelf.Height <= maxAcceptableHeight && paddedW <= page.Width - shelf.NextX {
        let waste = shelf.Height - paddedH
        if waste < bestWaste {
          bestWaste = waste
          bestIndex = i
          if waste == 0u { break }
        }
      }
    }
    if bestIndex >= 0 {
      var shelf = page.Shelves[bestIndex]
      slot = VulkanColorGlyphSlot(page.PageIndex, shelf.NextX, shelf.Y, bestIndex, shelf.NextX, false, page.ShelfCursorY)
      shelf.NextX += paddedW
      page.Shelves[bestIndex] = shelf
      return true
    }
    if paddedH > page.Height - page.ShelfCursorY { return false }
    let quantized = ((paddedH + ShelfHeightQuantum - 1u) / ShelfHeightQuantum) * ShelfHeightQuantum
    let shelfH = Math.Max(paddedH, Math.Min(quantized, page.Height - page.ShelfCursorY))
    slot = VulkanColorGlyphSlot(page.PageIndex, 0u, page.ShelfCursorY, page.Shelves.Count, 0u, true, page.ShelfCursorY)
    page.Shelves.Add(VulkanColorGlyphShelf(slot.Y, shelfH, paddedW))
    page.ShelfCursorY += shelfH
    return true
  }

  private func RollbackShelfPlacement(page VulkanColorGlyphAtlasPage, slot VulkanColorGlyphSlot) {
    if slot.OpenedNewShelf {
      if slot.ShelfIndex == page.Shelves.Count - 1 && slot.ShelfIndex >= 0 {
        page.Shelves.RemoveAt(slot.ShelfIndex)
        page.ShelfCursorY = slot.PrevShelfCursorY
      }
    } else if slot.ShelfIndex >= 0 && slot.ShelfIndex < page.Shelves.Count {
      var shelf = page.Shelves[slot.ShelfIndex]
      shelf.NextX = slot.PrevShelfX
      page.Shelves[slot.ShelfIndex] = shelf
    }
  }

  private func TryCreatePage(out createdIndex int32) bool {
    createdIndex = -1
    var slot int32 = 0
    while slot < pages.Count && pages[slot].Active { slot++ }
    let page = if slot < pages.Count { pages[slot] } else {
      let added = VulkanColorGlyphAtlasPage{ PageIndex: pages.Count }
      pages.Add(added)
      added
    }
    page.Reset(slot, pageWidth, pageHeight, nextTouch)
    nextTouch++
    let pageBytes = VkDeviceSize(pageWidth) * VkDeviceSize(pageHeight) * 4uL
    let version = nextVersion
    nextVersion++
    if device == VkDevice.Null {
      let id = nextOfflineLogicalId
      nextOfflineLogicalId++
      page.ImageId = ResourceId{ Kind: SceneResourceKind.Image, LogicalId: id, Version: version }
      page.SamplerId = ResourceId{ Kind: SceneResourceKind.Sampler, LogicalId: 1uL, Version: 1uL }
      page.CpuMirror = SoftwareImage(page.ImageId, int32(pageWidth), int32(pageHeight))
    } else if !AllocateGpuPage(page, version) {
      return false
    }
    page.Active = true
    pageByLogicalId[page.ImageId.LogicalId] = slot
    activePageCount++
    residentByteSize += pageBytes
    currentPageIndex = slot
    atlasGeneration++
    createdIndex = slot
    return true
  }

  private func AllocateGpuPage(page VulkanColorGlyphAtlasPage, version uint64) bool {
    guard let registry = identityRegistry, let resources = imageResources else { return false }
    let imageId = registry.AcquireColorAtlasPageId(out var providerId, out var sourceId, version)
    let growth = activePageCount > 0
    if growth { allocator.BeginCacheGrowth() }
    var created VulkanImageCreation
    var haveImage = false
    try {
      created = VulkanImageFactory.Create2D(
        device, dispatch, allocator, objectAccounting,
        VkExtent2D{ width: pageWidth, height: pageHeight }, VkConstants.VK_FORMAT_R8G8B8A8_UNORM,
        uint32(VkConstants.VK_IMAGE_USAGE_SAMPLED_BIT) | uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_DST_BIT),
        uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT),
        VulkanMemoryPolicy.DeviceLocalRequired, VulkanMemoryOwnerKind.GlyphAtlas
      )
      haveImage = true
      let samplerId = registry.LinearSamplerId
      if !resources.RegisterColorAtlasPage(imageId, providerId, sourceId, samplerId,
        created.Image, created.ImageView, pageWidth, pageHeight).Renderable {
        DestroyVulkanPageResources(created.Image, created.ImageView, created.Allocation)
        return false
      }
      page.Image = created.Image
      page.ImageView = created.ImageView
      page.Allocation = created.Allocation
      page.ImageId = imageId
      page.SamplerId = samplerId
      page.Registered = true
      return true
    } catch (error Exception) {
      let _ = error
      if haveImage { DestroyVulkanPageResources(created.Image, created.ImageView, created.Allocation) }
      return false
    } finally {
      if growth { allocator.EndCacheGrowth() }
    }
  }

  internal func TryEvictLruPage(nativeCompletedSerial uint64) bool {
    var bestOther = -1
    var bestOtherTouch uint64 = uint64.MaxValue
    var bestCurrent = -1
    for i in 0 ... pages.Count {
      let page = pages[i]
      if !page.Active || page.ProtectedInBatch || page.PendingUploadCount != 0 || page.LastUseSerial > nativeCompletedSerial { continue }
      if i == currentPageIndex {
        bestCurrent = i
      } else if page.LastTouch < bestOtherTouch {
        bestOtherTouch = page.LastTouch
        bestOther = i
      }
    }
    let victim = bestOther >= 0 ? bestOther : bestCurrent
    if victim < 0 { return false }
    RetirePage(victim, nativeCompletedSerial, false)
    evictionCount++
    atlasGeneration++
    return true
  }

  private func RetirePage(pageIndex int32, retireFence uint64, lost bool) {
    let page = pages[pageIndex]
    if !page.Active { return }
    for i in 0 ... page.Keys.Count {
      let key = page.Keys[i]
      if glyphs.TryGetValue(key, out var existing) && existing.PageIndex == pageIndex { glyphs.Remove(key) }
    }
    pageByLogicalId.Remove(page.ImageId.LogicalId)
    if page.Registered {
      if let resources = imageResources {
        try { resources.RemoveColorAtlasPage(page.ImageId, retireFence, lost) } catch (e Exception) { let _ = e }
      }
      page.Registered = false
    }
    if device != VkDevice.Null { DestroyVulkanPageResources(page.Image, page.ImageView, page.Allocation) }
    let pageBytes = VkDeviceSize(page.Width) * VkDeviceSize(page.Height) * 4uL
    page.ClearAfterRetire()
    activePageCount--
    residentByteSize = residentByteSize >= pageBytes ? residentByteSize - pageBytes : 0uL
    if currentPageIndex == pageIndex {
      currentPageIndex = -1
      for i in 0 ... pages.Count {
        if pages[i].Active {
          currentPageIndex = i
          break
        }
      }
    }
  }

  private func WritePaddedSubRect(
    dstBase *uint8, dstRowStride int32, paddedW uint32, paddedH uint32,
    contentW uint32, contentH uint32, premultipliedRgba []uint8
  ) {
    let paddedRowBytes = int32(paddedW * 4u)
    let contentRowBytes = int32(contentW * 4u)
    let padBytes = int32(PaddingPixels * 4u)
    Span[uint8](dstBase, paddedRowBytes).Clear()
    Span[uint8](dstBase + int32(paddedH - 1u) * dstRowStride, paddedRowBytes).Clear()
    fixed srcPtr *uint8 = premultipliedRgba {
      for cy in 0 ... int32(contentH) {
        let dstRow = dstBase + (cy + int32(PaddingPixels)) * dstRowStride
        Span[uint8](dstRow, padBytes).Clear()
        Buffer.MemoryCopy(srcPtr + cy * contentRowBytes, dstRow + padBytes, int64(contentRowBytes), int64(contentRowBytes))
        Span[uint8](dstRow + padBytes + contentRowBytes, padBytes).Clear()
      }
    }
  }

  private func StagePaddedSubRect(
    page VulkanColorGlyphAtlasPage, key VulkanColorGlyphKey, slot VulkanColorGlyphSlot,
    paddedW uint32, paddedH uint32, contentW uint32, contentH uint32, premultipliedRgba []uint8
  ) bool {
    let byteCount = VkDeviceSize(paddedW) * VkDeviceSize(paddedH) * 4uL
    if device == VkDevice.Null {
      guard let mirror = page.CpuMirror else { return false }
      let pixels = mirror.Levels[0].Pixels
      let padding = int32(PaddingPixels)
      for y in 0 ... int32(paddedH) {
        let destination = int32(slot.Y + uint32(y)) * int32(page.Width) + int32(slot.X)
        Array.Clear(pixels, destination, int32(paddedW))
        if y < padding || y >= padding + int32(contentH) { continue }
        for x in 0 ... int32(contentW) {
          let source = ((y - padding) * int32(contentW) + x) * 4
          pixels[destination + padding + x] = (uint32(premultipliedRgba[source + 3]) << 24)
            | (uint32(premultipliedRgba[source]) << 16) | (uint32(premultipliedRgba[source + 1]) << 8)
            | uint32(premultipliedRgba[source + 2])
        }
      }
      if !deferUploads { return true }
      page.PendingUploadCount++
      pendingUploads.Add(VulkanColorGlyphDirtyUpload(slot, -1, 0uL, paddedW, paddedH, key))
      return true
    }
    if !TryReserveStaging(byteCount, out var chunkIndex, out var offset) { return false }
    let chunk = stagingChunks[chunkIndex]
    WritePaddedSubRect(*uint8(nint(chunk.Mapped) + nint(offset)), int32(paddedW * 4u), paddedW, paddedH, contentW, contentH, premultipliedRgba)
    chunk.Pending = true
    page.PendingUploadCount++
    pendingUploads.Add(VulkanColorGlyphDirtyUpload(slot, chunkIndex, offset, paddedW, paddedH, key))
    return true
  }

  private func TryReserveStaging(byteCount VkDeviceSize, out chunkIndex int32, out offset VkDeviceSize) bool {
    chunkIndex = -1
    offset = 0uL
    for i in 0 ... stagingChunks.Count {
      let candidate = stagingChunks[i]
      if candidate.HasFreeRange {
        let aligned = (candidate.Used + StagingOffsetAlignment - 1uL) & ~(StagingOffsetAlignment - 1uL)
        if aligned <= candidate.Capacity && byteCount <= candidate.Capacity - aligned {
          offset = aligned
          candidate.Used = aligned + byteCount
          chunkIndex = i
          return true
        }
      }
    }
    let alignedBytes = (byteCount + StagingOffsetAlignment - 1uL) & ~(StagingOffsetAlignment - 1uL)
    let requiredCapacity = Math.Max(DefaultStagingChunkBytes, alignedBytes)
    try {
      let creation = VulkanBufferFactory.CreateMapped(
        device, dispatch, allocator, objectAccounting, requiredCapacity,
        uint32(VkConstants.VK_BUFFER_USAGE_TRANSFER_SRC_BIT), VulkanMemoryPolicy.HostVisibleCoherentCached
      )
      chunkIndex = stagingChunks.Count
      offset = 0uL
      stagingChunks.Add(VulkanColorGlyphStagingChunk{
        Buffer: creation.Buffer, Allocation: creation.Allocation,
        Mapped: nint(creation.Allocation.mapped), Capacity: requiredCapacity, Used: byteCount,
      })
      return true
    } catch (error Exception) {
      let _ = error
      return false
    }
  }

  private func ReleaseAccounting() {
    if let accounting = objectAccounting { try { accounting.Release() } catch (e Exception) { let _ = e } }
  }

  private func DestroyVulkanPageResources(image VkImage, view VkImageView, allocation VulkanMemoryAllocation?) {
    if view != VkImageView.Null {
      try { dispatch.vkDestroyImageView(device, view, nil) } catch (e Exception) { let _ = e }
      ReleaseAccounting()
    }
    if image != VkImage.Null {
      try { dispatch.vkDestroyImage(device, image, nil) } catch (e Exception) { let _ = e }
      ReleaseAccounting()
    }
    if let mem = allocation { try { allocator.Release(mem) } catch (e Exception) { let _ = e } }
  }

  private func DestroyStagingChunk(chunk VulkanColorGlyphStagingChunk) {
    if chunk.Buffer != VkBuffer.Null {
      try { dispatch.vkDestroyBuffer(device, chunk.Buffer, nil) } catch (e Exception) { let _ = e }
      ReleaseAccounting()
      chunk.Buffer = VkBuffer.Null
    }
    if let allocation = chunk.Allocation {
      try { allocator.Release(allocation) } catch (e Exception) { let _ = e }
      chunk.Allocation = nil
    }
    chunk.Mapped = nint(0)
  }

  public func CollectFrameResource(completedSerial uint64) { let _ = Collect(completedSerial) }

  private func DisposeCore(lost bool) {
    if disposed { return }
    disposed = true
    if lost { deviceLost = true }
    pendingUploads.Clear()
    dirtyPageIndices.Clear()
    for i in 0 ... pages.Count { if pages[i].Active { RetirePage(i, completedSerial, lost) } }
    glyphs.Clear()
    pageByLogicalId.Clear()
    if device != VkDevice.Null {
      for i in 0 ... stagingChunks.Count { DestroyStagingChunk(stagingChunks[i]) }
      stagingChunks.Clear()
    }
  }

  public func DisposeAfterDeviceLoss() { DisposeCore(true) }
  public func Dispose() { DisposeCore(false) }
  deinit { try { Dispose() } catch (error Exception) { let _ = error } }
}
