package Goo

import System
import System.Collections.Generic

internal data struct ColorGlyphKey(ProviderId int32, GlyphId uint32, Ppem int32) { }

internal data struct ColorShelf(Y uint32, Height uint32, NextX uint32) { }

internal data struct ColorSlot(
  PageIndex int32, X uint32, Y uint32, ShelfIndex int32,
  PrevShelfX uint32, OpenedNewShelf bool, PrevShelfCursorY uint32) { }

internal data struct ColorUpload(
  Slot ColorSlot, StagingIndex int32, StagingOffset VkDeviceSize,
  Width uint32, Height uint32, Key ColorGlyphKey) { }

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

internal sealed class ColorChunk {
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

internal sealed class ColorPage {
  internal var PageIndex int32
  internal var Image VkImage = VkImage.Null
  internal var ImageView VkImageView = VkImageView.Null
  internal var Allocation VulkanMemoryAllocation?
  internal var ImageId ResourceId
  internal var SamplerId ResourceId
  internal var ImageLayout VkImageLayout = VkConstants.VK_IMAGE_LAYOUT_UNDEFINED
  internal var ShelfCursorY uint32
  internal let Shelves List[ColorShelf] = List[ColorShelf](8)
  internal let Keys List[ColorGlyphKey] = List[ColorGlyphKey](32)
  internal var GlyphCount int32
  internal var LastUseSerial uint64
  internal var LastTouch uint64
  internal var Active bool
  internal var ProtectedInBatch bool
  internal var PendingUploadCount int32
  internal var CpuMirror SoftwareImage?
}

internal unsafe sealed class VulkanColorGlyphAtlas : IVulkanFrameResource {
  internal const DefaultPageWidth uint32 = 1024u
  internal const DefaultPageHeight uint32 = 1024u
  internal const MaxPageWidth uint32 = 2048u
  internal const MaxPageHeight uint32 = 2048u
  internal const PaddingPixels uint32 = 1u
  internal const DefaultBudgetBytes VkDeviceSize = 67108864uL
  private const DefaultStagingBytes VkDeviceSize = 1048576uL
  private const StagingAlign VkDeviceSize = 16uL
  private const ShelfQuantum uint32 = 8u
  private const OfflineIdBase uint64 = 0x8000000000000000uL

  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let allocator VulkanMemoryAllocator
  private let imageResources VulkanImageResources?
  private let identities VulkanImageIdentityRegistry?
  private let acc VulkanObjectAccounting?
  private var pageW uint32
  private var pageH uint32
  private var budgetBytes VkDeviceSize
  private var maxPages int32
  private let deferUploads bool = true
  private let glyphs Dictionary[ColorGlyphKey, VulkanColorGlyphPlacement] =
    Dictionary[ColorGlyphKey, VulkanColorGlyphPlacement]()
  private let pages List[ColorPage] = List[ColorPage]()
  private let pageById Dictionary[uint64, int32] = Dictionary[uint64, int32]()
  private let chunks List[ColorChunk] = List[ColorChunk]()
  private let uploads List[ColorUpload] = List[ColorUpload]()
  private let dirtyPages List[int32] = List[int32]()
  private var barriers []VkImageMemoryBarrier2 = Array.Empty[VkImageMemoryBarrier2]()
  private var copies []VkBufferImageCopy = Array.Empty[VkBufferImageCopy]()
  private var nextOfflineId uint64 = OfflineIdBase + 1uL
  private var nextVersion uint64 = 1uL
  private var nextTouch uint64 = 1uL
  private var curPage int32 = -1
  private var completedSerial uint64
  private var disposed bool
  private var deviceLost bool

  internal prop ActivePageCount int32 { get; private set }
  internal prop CachedGlyphCount int32 { get -> glyphs.Count }
  internal prop EvictionCount uint64 { get; private set }
  internal prop ResidentByteSize VkDeviceSize { get; private set }
  internal prop PendingUploadCount int32 { get -> uploads.Count }
  internal prop AtlasGeneration uint64 { get; private set }

  internal init(
    nativePageWidth uint32 = DefaultPageWidth, nativePageHeight uint32 = DefaultPageHeight,
    nativeMaxPages int32 = 16, nativeBudgetBytes VkDeviceSize = DefaultBudgetBytes,
    deferOfflineUploads bool = true) {
    if nativeMaxPages <= 0 { throw ArgumentOutOfRangeException("nativeMaxPages") }
    deferUploads = deferOfflineUploads
    InitSizing(nativePageWidth, nativePageHeight, nativeBudgetBytes, nativeMaxPages)
  }

  internal init(
    nativeDevice VkDevice, nativeDispatch VkDeviceDispatch, nativeAllocator VulkanMemoryAllocator,
    nativeImageResources VulkanImageResources?, nativeIdentityRegistry VulkanImageIdentityRegistry?,
    nativeGeneration uint64, nativeObjectAccounting VulkanObjectAccounting?,
    nativeDiagnostics VulkanDiagnostics?, nativePageWidth uint32 = DefaultPageWidth,
    nativePageHeight uint32 = DefaultPageHeight, nativeBudgetBytes VkDeviceSize = DefaultBudgetBytes) {
    if nativeDevice == VkDevice.Null { throw ArgumentException("Vulkan device is null", "nativeDevice") }
    if nativeGeneration == 0uL { throw ArgumentOutOfRangeException("nativeGeneration") }
    let _ = nativeDiagnostics
    device = nativeDevice
    dispatch = nativeDispatch
    allocator = nativeAllocator
    imageResources = nativeImageResources
    identities = nativeIdentityRegistry
    acc = nativeObjectAccounting
    InitSizing(nativePageWidth, nativePageHeight, nativeBudgetBytes, 0)
  }

  private func InitSizing(w uint32, h uint32, budget VkDeviceSize, explicitMax int32) {
    if w < 8u || h < 8u || w > MaxPageWidth || h > MaxPageHeight {
      throw ArgumentOutOfRangeException("pageSize")
    }
    AtlasGeneration = 1uL
    pageW = w
    pageH = h
    let single = PageBytes(w, h)
    budgetBytes = Math.Max(budget, single)
    maxPages = explicitMax > 0 ? explicitMax : Math.Max(1, int32(budgetBytes / single))
  }

  shared {
    private func PageBytes(w uint32, h uint32) VkDeviceSize -> VkDeviceSize(w) * VkDeviceSize(h) * 4uL

    private func AlignStaging(sz VkDeviceSize) VkDeviceSize ->
      (sz + StagingAlign - 1uL) & ~(StagingAlign - 1uL)

    internal func PremultiplyRgba(rgba []uint8, width int32, height int32) []uint8 ->
      PremultiplyRgbaSpan(ReadOnlySpan[uint8](rgba), width, height)

    internal func PremultiplyRgbaSpan(rgba ReadOnlySpan[uint8], width int32, height int32) []uint8 {
      if width <= 0 || height <= 0 || int64(width) * int64(height) * 4L > int64(rgba.Length) {
        throw ArgumentOutOfRangeException("width")
      }
      let total = width * height * 4
      let res = [total]uint8
      var i = 0
      while i < total {
        let a = uint32(rgba[i + 3])
        if a == 255u {
          for k in 0 ... 4 { res[i + k] = rgba[i + k] }
        } else if a > 0u {
          for k in 0 ... 3 { res[i + k] = uint8((uint32(rgba[i + k]) * a + 127u) / 255u) }
          res[i + 3] = uint8(a)
        }
        i += 4
      }
      return res
    }

    private func ResampleRgba(src []uint8, sw int32, sh int32, dw int32, dh int32) []uint8 {
      let dst = [dw * dh * 4]uint8
      for y in 0 ... dh {
        let sy = Math.Min(int32((int64(y) * int64(sh)) / int64(dh)), sh - 1)
        for x in 0 ... dw {
          let sx = Math.Min(int32((int64(x) * int64(sw)) / int64(dw)), sw - 1)
          Array.Copy(src, (sy * sw + sx) * 4, dst, (y * dw + x) * 4, 4)
        }
      }
      return dst
    }
  }

  private func Touch(p ColorPage, protect bool = true) {
    if protect { p.ProtectedInBatch = true }
    p.LastTouch = nextTouch
    nextTouch++
  }

  private func FindActivePage(id ResourceId) ColorPage? {
    if !id.IsValid || !pageById.TryGetValue(id.LogicalId, out var i) || i < 0 || i >= pages.Count {
      return nil
    }
    let p = pages[i]
    return p.Active && p.ImageId.Version == id.Version ? p : nil
  }

  internal func BeginCompile(nativeCompletedSerial uint64) {
    if disposed || deviceLost { return }
    if nativeCompletedSerial > completedSerial { completedSerial = nativeCompletedSerial }
    for p in pages { if p.Active { p.ProtectedInBatch = false } }
  }

  internal func IsPlacementResident(placement VulkanColorGlyphPlacement) bool {
    if disposed || deviceLost || !placement.Valid
      || placement.PageIndex < 0 || placement.PageIndex >= pages.Count { return false }
    let p = pages[placement.PageIndex]
    return p.Active && p.ImageId.IsValid
      && p.ImageId.LogicalId == placement.ImageId.LogicalId
      && p.ImageId.Version == placement.ImageId.Version
  }

  internal func TouchPage(imageId ResourceId) {
    if !disposed && !deviceLost { if let p = FindActivePage(imageId) { Touch(p) } }
  }

  internal func TryGetCachedPlacement(
    family string, provider VulkanTextProvider, glyphId uint32, ppem int32,
    out placement VulkanColorGlyphPlacement) bool {
    let _ = family
    placement = VulkanColorGlyphPlacement{}
    if disposed || deviceLost || provider == nil { return false }
    let key = ColorGlyphKey(provider.ProviderId, glyphId, ppem)
    if glyphs.TryGetValue(key, out var c) && IsPlacementResident(c) {
      Touch(pages[c.PageIndex])
      placement = c
      return true
    }
    return false
  }

  internal func TryAcquireGlyph(
    family string, provider VulkanTextProvider, glyphId uint32, ppem int32,
    pixelWidth int32, pixelHeight int32, premultipliedRgba []uint8,
    extents VulkanTextGlyphExtents, scale int32, out placement VulkanColorGlyphPlacement) bool {
    if TryGetCachedPlacement(family, provider, glyphId, ppem, out placement) { return true }
    if disposed || deviceLost || provider == nil || pixelWidth <= 0 || pixelHeight <= 0
      || int64(pixelWidth) * int64(pixelHeight) * 4L > int64(premultipliedRgba.Length) { return false }
    var px = premultipliedRgba
    var cw = uint32(pixelWidth)
    var ch = uint32(pixelHeight)
    let maxW = pageW - PaddingPixels * 2u
    let maxH = pageH - PaddingPixels * 2u
    if cw > maxW || ch > maxH {
      if cw > maxW {
        ch = Math.Max(1u, uint32(uint64(ch) * uint64(maxW) / uint64(cw)))
        cw = maxW
      }
      if ch > maxH {
        cw = Math.Max(1u, uint32(uint64(cw) * uint64(maxH) / uint64(ch)))
        ch = maxH
      }
      px = ResampleRgba(premultipliedRgba, pixelWidth, pixelHeight, int32(cw), int32(ch))
    }
    let key = ColorGlyphKey(provider.ProviderId, glyphId, ppem)
    let pw = cw + PaddingPixels * 2u
    let ph = ch + PaddingPixels * 2u
    if !TryPlaceGlyph(pw, ph, out var slot) { return false }
    let p = pages[slot.PageIndex]
    if !StagePaddedSubRect(p, key, slot, pw, ph, cw, ch, px) {
      RollbackShelf(p, slot)
      return false
    }
    p.GlyphCount++
    Touch(p)
    curPage = slot.PageIndex
    let cx = slot.X + PaddingPixels
    let cy = slot.Y + PaddingPixels
    let invW = 1.0F / float32(pageW)
    let invH = 1.0F / float32(pageH)
    placement = VulkanColorGlyphPlacement{
      PageIndex: slot.PageIndex, ImageId: p.ImageId, SamplerId: p.SamplerId,
      AtlasGeneration: AtlasGeneration, PixelWidth: cw, PixelHeight: ch,
      ContentX: cx, ContentY: cy, ContentWidth: cw, ContentHeight: ch,
      SourceX: float32(cx) * invW, SourceY: float32(cy) * invH,
      SourceWidth: float32(cw) * invW, SourceHeight: float32(ch) * invH,
      Extents: extents, Scale: scale, Valid: true,
    }
    glyphs[key] = placement
    p.Keys.Add(key)
    return true
  }

  internal func LookupOfflineImage(id ResourceId) SoftwareImage? ->
    id.LogicalId >= OfflineIdBase ? FindActivePage(id)?.CpuMirror : nil

  internal func LookupOfflineGlyphCount(id ResourceId) int32 ->
    id.LogicalId >= OfflineIdBase ? (FindActivePage(id)?.GlyphCount ?? 0) : 0

  internal func ReadOfflinePixelRgba(pageIndex int32, x uint32, y uint32) uint32 {
    if pageIndex < 0 || pageIndex >= pages.Count { throw ArgumentOutOfRangeException("pageIndex") }
    guard let mirror = pages[pageIndex].CpuMirror else {
      throw InvalidOperationException("Color glyph atlas page does not have CPU mirror bytes")
    }
    if x >= pageW || y >= pageH { throw ArgumentOutOfRangeException("x") }
    let p = mirror.Levels[0].Pixels[int32(y * pageW + x)]
    return (p & 0xff00ff00u) | ((p & 0xff0000u) >> 16) | ((p & 255u) << 16)
  }

  internal func MarkUsed(submissionSerial uint64) {
    if disposed || deviceLost || submissionSerial == 0uL { return }
    for p in pages {
      if p.Active && p.ProtectedInBatch {
        if submissionSerial > p.LastUseSerial { p.LastUseSerial = submissionSerial }
        Touch(p, false)
      }
    }
  }

  internal func RecordUploads(commandBuffer VkCommandBuffer) {
    if disposed || deviceLost || commandBuffer == VkCommandBuffer.Null || uploads.Count == 0 { return }
    if device == VkDevice.Null {
      for p in pages { p.PendingUploadCount = 0 }
      uploads.Clear()
      return
    }
    dirtyPages.Clear()
    for item in uploads {
      if !dirtyPages.Contains(item.Slot.PageIndex) { dirtyPages.Add(item.Slot.PageIndex) }
    }
    RecordPageTransitions(commandBuffer, true)
    if copies.Length < uploads.Count { copies = [uploads.Count]VkBufferImageCopy }
    let sub = VkImageSubresourceLayers{
      aspectMask: uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT), layerCount: 1u,
    }
    for pi in dirtyPages {
      let p = pages[pi]
      if !p.Active || p.Image == VkImage.Null { continue }
      for c in 0 ... chunks.Count {
        let ch = chunks[c]
        if ch.Buffer == VkBuffer.Null { continue }
        var n = 0
        for item in uploads {
          if item.Slot.PageIndex != pi || item.StagingIndex != c { continue }
          copies[n] = VkBufferImageCopy{
            bufferOffset: item.StagingOffset, bufferRowLength: item.Width, bufferImageHeight: item.Height,
            imageSubresource: sub,
            imageOffset: VkOffset3D{ x: int32(item.Slot.X), y: int32(item.Slot.Y) },
            imageExtent: VkExtent3D{ width: item.Width, height: item.Height, depth: 1u },
          }
          n++
        }
        if n > 0 {
          fixed cp *VkBufferImageCopy = copies {
            dispatch.vkCmdCopyBufferToImage(commandBuffer, ch.Buffer, p.Image,
              VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, uint32(n), cp)
          }
          ch.UploadCommandBuffer = commandBuffer
          ch.Recorded = true
        }
      }
      p.PendingUploadCount = 0
    }
    RecordPageTransitions(commandBuffer, false)
    uploads.Clear()
    dirtyPages.Clear()
  }

  private func RecordPageTransitions(cmd VkCommandBuffer, toDst bool) {
    if barriers.Length < dirtyPages.Count { barriers = [dirtyPages.Count]VkImageMemoryBarrier2 }
    let xferDst = VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL
    let xfer = VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT
    let frag = VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT
    let xferW = VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT
    let sampled = VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT
    let dstL = toDst ? xferDst : VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL
    let dstS = toDst ? xfer : frag
    let dstA = toDst ? xferW : sampled
    var n = 0
    for pi in dirtyPages {
      let p = pages[pi]
      if !p.Active || p.Image == VkImage.Null { continue }
      let oldL = toDst ? p.ImageLayout : xferDst
      let undef = toDst && oldL == VkConstants.VK_IMAGE_LAYOUT_UNDEFINED
      barriers[n] = VkImageMemoryBarrier2{
        sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER_2,
        srcStageMask: !toDst ? xfer : (undef ? VkConstants.VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT : frag),
        srcAccessMask: !toDst ? xferW : (undef ? 0uL : sampled),
        dstStageMask: dstS, dstAccessMask: dstA, oldLayout: oldL, newLayout: dstL,
        srcQueueFamilyIndex: VkConstants.VK_QUEUE_FAMILY_IGNORED,
        dstQueueFamilyIndex: VkConstants.VK_QUEUE_FAMILY_IGNORED,
        image: p.Image, subresourceRange: VulkanTransitions.ColorSubresourceRange(),
      }
      p.ImageLayout = dstL
      n++
    }
    if n > 0 {
      fixed bp *VkImageMemoryBarrier2 = barriers {
        var dep = VkDependencyInfo{
          sType: VkConstants.VK_STRUCTURE_TYPE_DEPENDENCY_INFO,
          imageMemoryBarrierCount: uint32(n), pImageMemoryBarriers: bp,
        }
        dispatch.vkCmdPipelineBarrier2(cmd, &dep)
      }
    }
  }

  internal func FlushBeforeSubmit() VkResult {
    if disposed || deviceLost || device == VkDevice.Null { return VkConstants.VK_SUCCESS }
    for ch in chunks {
      if !ch.Pending || ch.FlushPrepared || ch.Used == 0uL { continue }
      if let mem = ch.Allocation {
        let r = allocator.FlushBeforeSubmit(mem, 0uL, ch.Used)
        if r != VkConstants.VK_SUCCESS { return r }
      }
      ch.FlushPrepared = true
    }
    return VkConstants.VK_SUCCESS
  }

  internal func MarkSubmitted(commandBuffer VkCommandBuffer, submissionSerial uint64) {
    if disposed || deviceLost || submissionSerial == 0uL { return }
    for ch in chunks {
      if ch.Pending && ch.Recorded && !ch.Submitted && ch.UploadCommandBuffer == commandBuffer {
        ch.Submitted = true
        ch.SubmissionSerial = submissionSerial
      }
    }
    MarkUsed(submissionSerial)
  }

  internal func AbortUploads() {
    if disposed { return }
    var i = uploads.Count - 1
    while i >= 0 {
      let item = uploads[i]
      let p = pages[item.Slot.PageIndex]
      if glyphs.Remove(item.Key) && p.GlyphCount > 0 { p.GlyphCount-- }
      if p.Keys.Count > 0 && p.Keys[p.Keys.Count - 1] == item.Key { p.Keys.RemoveAt(p.Keys.Count - 1) }
      else { p.Keys.Remove(item.Key) }
      RollbackShelf(p, item.Slot)
      i--
    }
    uploads.Clear()
    dirtyPages.Clear()
    for p in pages { p.PendingUploadCount = 0 }
    for ch in chunks { if !ch.Submitted { ch.ResetState() } }
  }

  internal func Collect(nativeCompletedSerial uint64) bool {
    if disposed || deviceLost { return false }
    if nativeCompletedSerial > completedSerial { completedSerial = nativeCompletedSerial }
    var any = false
    var idle = 0
    var i = chunks.Count - 1
    while i >= 0 {
      let ch = chunks[i]
      if ch.Submitted && ch.SubmissionSerial <= completedSerial {
        ch.ResetState()
        any = true
      }
      if !ch.Pending && !ch.Submitted && !ch.Recorded {
        idle++
        if idle > 1 && device != VkDevice.Null {
          DestroyChunk(ch)
          chunks.RemoveAt(i)
          any = true
        }
      }
      i--
    }
    while ResidentByteSize > budgetBytes && TryEvictLruPage(completedSerial) { any = true }
    return any
  }

  internal func PublishCompletedUploads() { let _ = Collect(completedSerial) }

  private func TryPlaceGlyph(pw uint32, ph uint32, out slot ColorSlot) bool {
    slot = ColorSlot{}
    if curPage >= 0 && curPage < pages.Count && pages[curPage].Active
      && TryPlaceOnShelves(pages[curPage], pw, ph, out slot) { return true }
    for i in 0 ... pages.Count {
      if i != curPage && pages[i].Active && TryPlaceOnShelves(pages[i], pw, ph, out slot) { return true }
    }
    let single = PageBytes(pageW, pageH)
    while true {
      if ActivePageCount < maxPages && ResidentByteSize + single <= budgetBytes {
        return TryCreatePage(out let idx) && TryPlaceOnShelves(pages[idx], pw, ph, out slot)
      }
      if !TryEvictLruPage(completedSerial) { return false }
    }
  }

  private func TryPlaceOnShelves(p ColorPage, pw uint32, ph uint32, out slot ColorSlot) bool {
    slot = ColorSlot{}
    if pw > pageW || ph > pageH { return false }
    var best = -1
    var bestWaste = uint32.MaxValue
    let maxH = ph + Math.Max(ShelfQuantum * 2u, ph / 2u)
    for i in 0 ... p.Shelves.Count {
      let s = p.Shelves[i]
      if s.Height >= ph && s.Height <= maxH && pw <= pageW - s.NextX {
        let w = s.Height - ph
        if w < bestWaste {
          bestWaste = w
          best = i
          if w == 0u { break }
        }
      }
    }
    if best >= 0 {
      let s = p.Shelves[best]
      slot = ColorSlot(p.PageIndex, s.NextX, s.Y, best, s.NextX, false, p.ShelfCursorY)
      p.Shelves[best] = s with { NextX = s.NextX + pw }
      return true
    }
    if ph > pageH - p.ShelfCursorY { return false }
    let q = ((ph + ShelfQuantum - 1u) / ShelfQuantum) * ShelfQuantum
    let sh = Math.Max(ph, Math.Min(q, pageH - p.ShelfCursorY))
    slot = ColorSlot(p.PageIndex, 0u, p.ShelfCursorY, p.Shelves.Count, 0u, true, p.ShelfCursorY)
    p.Shelves.Add(ColorShelf(slot.Y, sh, pw))
    p.ShelfCursorY += sh
    return true
  }

  private func RollbackShelf(p ColorPage, slot ColorSlot) {
    if slot.OpenedNewShelf {
      if slot.ShelfIndex == p.Shelves.Count - 1 && slot.ShelfIndex >= 0 {
        p.Shelves.RemoveAt(slot.ShelfIndex)
        p.ShelfCursorY = slot.PrevShelfCursorY
      }
    } else if slot.ShelfIndex >= 0 && slot.ShelfIndex < p.Shelves.Count {
      p.Shelves[slot.ShelfIndex] = p.Shelves[slot.ShelfIndex] with { NextX = slot.PrevShelfX }
    }
  }

  private func TryCreatePage(out createdIdx int32) bool {
    createdIdx = -1
    var slot = 0
    while slot < pages.Count && pages[slot].Active { slot++ }
    let p = ColorPage{ PageIndex: slot, LastTouch: nextTouch }
    nextTouch++
    if slot < pages.Count { pages[slot] = p } else { pages.Add(p) }
    let ver = nextVersion
    nextVersion++
    if device == VkDevice.Null {
      let id = nextOfflineId
      nextOfflineId++
      p.ImageId = ResourceId{ Kind: SceneResourceKind.Image, LogicalId: id, Version: ver }
      p.SamplerId = ResourceId{ Kind: SceneResourceKind.Sampler, LogicalId: 1uL, Version: 1uL }
      p.CpuMirror = SoftwareImage(p.ImageId, int32(pageW), int32(pageH))
    } else if !AllocateGpuPage(p, ver) { return false }
    p.Active = true
    pageById[p.ImageId.LogicalId] = slot
    ActivePageCount++
    ResidentByteSize += PageBytes(pageW, pageH)
    curPage = slot
    AtlasGeneration++
    createdIdx = slot
    return true
  }

  private func AllocateGpuPage(p ColorPage, ver uint64) bool {
    guard let reg = identities, let res = imageResources else { return false }
    let imgId = reg.AcquireColorAtlasPageId(out var provId, out var srcId, ver)
    let grow = ActivePageCount > 0
    if grow { allocator.BeginCacheGrowth() }
    var cr VulkanImageCreation
    var have = false
    try {
      cr = VulkanImageFactory.Create2D(device, dispatch, allocator, acc,
        VkExtent2D{ width: pageW, height: pageH }, VkConstants.VK_FORMAT_R8G8B8A8_UNORM,
        uint32(VkConstants.VK_IMAGE_USAGE_SAMPLED_BIT) | uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_DST_BIT),
        uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT),
        VulkanMemoryPolicy.DeviceLocalRequired, VulkanMemoryOwnerKind.GlyphAtlas)
      have = true
      let smpId = reg.LinearSamplerId
      let lk = res.RegisterColorAtlasPage(
        imgId, provId, srcId, smpId, cr.Image, cr.ImageView, pageW, pageH)
      if !lk.Renderable {
        DestroyPageResources(cr.Image, cr.ImageView, cr.Allocation)
        return false
      }
      p.Image = cr.Image
      p.ImageView = cr.ImageView
      p.Allocation = cr.Allocation
      p.ImageId = imgId
      p.SamplerId = smpId
      return true
    } catch (_ Exception) {
      if have { DestroyPageResources(cr.Image, cr.ImageView, cr.Allocation) }
      return false
    } finally { if grow { allocator.EndCacheGrowth() } }
  }

  internal func TryEvictLruPage(nativeCompletedSerial uint64) bool {
    var bestOther = -1
    var bestTouch = uint64.MaxValue
    var bestCur = -1
    for i in 0 ... pages.Count {
      let p = pages[i]
      if !p.Active || p.ProtectedInBatch || p.PendingUploadCount != 0
        || p.LastUseSerial > nativeCompletedSerial { continue }
      if i == curPage { bestCur = i }
      else if p.LastTouch < bestTouch {
        bestTouch = p.LastTouch
        bestOther = i
      }
    }
    let victim = bestOther >= 0 ? bestOther : bestCur
    if victim < 0 { return false }
    RetirePage(victim, nativeCompletedSerial, false)
    EvictionCount++
    AtlasGeneration++
    return true
  }

  private func RetirePage(pi int32, retireFence uint64, lost bool) {
    let p = pages[pi]
    if !p.Active { return }
    for key in p.Keys {
      if glyphs.TryGetValue(key, out var ex) && ex.PageIndex == pi { glyphs.Remove(key) }
    }
    pageById.Remove(p.ImageId.LogicalId)
    if device != VkDevice.Null {
      if let res = imageResources {
        try { res.RemoveColorAtlasPage(p.ImageId, retireFence, lost) } catch (_ Exception) { }
      }
      DestroyPageResources(p.Image, p.ImageView, p.Allocation)
    }
    let bytes = PageBytes(pageW, pageH)
    pages[pi] = ColorPage{ PageIndex: pi }
    ActivePageCount--
    ResidentByteSize = ResidentByteSize >= bytes ? ResidentByteSize - bytes : 0uL
    if curPage == pi {
      curPage = -1
      for i in 0 ... pages.Count {
        if pages[i].Active {
          curPage = i
          break
        }
      }
    }
  }

  private func StagePaddedSubRect(
    p ColorPage, key ColorGlyphKey, slot ColorSlot,
    pw uint32, ph uint32, cw uint32, ch uint32, rgba []uint8) bool {
    var chunkIdx = -1
    var off = 0uL
    if device == VkDevice.Null {
      guard let mirror = p.CpuMirror else { return false }
      let px = mirror.Levels[0].Pixels
      let pad = int32(PaddingPixels)
      for y in 0 ... int32(ph) {
        let dst = int32(slot.Y + uint32(y)) * int32(pageW) + int32(slot.X)
        Array.Clear(px, dst, int32(pw))
        if y < pad || y >= pad + int32(ch) { continue }
        for x in 0 ... int32(cw) {
          let s = ((y - pad) * int32(cw) + x) * 4
          px[dst + pad + x] = (uint32(rgba[s + 3]) << 24) | (uint32(rgba[s]) << 16)
            | (uint32(rgba[s + 1]) << 8) | uint32(rgba[s + 2])
        }
      }
      if !deferUploads { return true }
    } else {
      if !TryReserveStaging(PageBytes(pw, ph), out chunkIdx, out off) { return false }
      let chunk = chunks[chunkIdx]
      let dstBase = *uint8(nint(chunk.Mapped) + nint(off))
      let dstRow = int32(pw * 4u)
      let srcRow = int32(cw * 4u)
      let padB = int32(PaddingPixels * 4u)
      Span[uint8](dstBase, int32(pw * ph * 4u)).Clear()
      fixed sp *uint8 = rgba {
        for cy in 0 ... int32(ch) {
          Buffer.MemoryCopy(sp + cy * srcRow, dstBase + (cy + int32(PaddingPixels)) * dstRow + padB,
            int64(srcRow), int64(srcRow))
        }
      }
      chunk.Pending = true
    }
    p.PendingUploadCount++
    uploads.Add(ColorUpload(slot, chunkIdx, off, pw, ph, key))
    return true
  }

  private func TryReserveStaging(bytes VkDeviceSize, out chunkIdx int32, out off VkDeviceSize) bool {
    chunkIdx = -1
    off = 0uL
    for i in 0 ... chunks.Count {
      let c = chunks[i]
      if !c.HasFreeRange { continue }
      let aligned = AlignStaging(c.Used)
      if aligned <= c.Capacity && bytes <= c.Capacity - aligned {
        off = aligned
        c.Used = aligned + bytes
        chunkIdx = i
        return true
      }
    }
    let req = Math.Max(DefaultStagingBytes, AlignStaging(bytes))
    try {
      let cr = VulkanBufferFactory.CreateMapped(device, dispatch, allocator, acc, req,
        uint32(VkConstants.VK_BUFFER_USAGE_TRANSFER_SRC_BIT), VulkanMemoryPolicy.HostVisibleCoherentCached)
      chunkIdx = chunks.Count
      off = 0uL
      chunks.Add(ColorChunk{
        Buffer: cr.Buffer, Allocation: cr.Allocation, Mapped: nint(cr.Allocation.mapped),
        Capacity: req, Used: bytes,
      })
      return true
    } catch (_ Exception) { return false }
  }

  private func DestroyPageResources(img VkImage, view VkImageView, alloc VulkanMemoryAllocation?) {
    var v = view
    var im = img
    VulkanImageFactory.DestroyImageView(device, dispatch, ref v, acc, true)
    VulkanImageFactory.DestroyImage(device, dispatch, ref im, acc, true)
    if let mem = alloc { VulkanImageFactory.ReleaseAllocation(allocator, mem, true) }
  }

  private func DestroyChunk(ch ColorChunk) {
    DestroyVkBuffer(device, dispatch, allocator, acc, ref ch.Buffer, ref ch.Allocation)
    ch.Mapped = nint(0)
  }

  public func CollectFrameResource(completedSerial uint64) { let _ = Collect(completedSerial) }
  public func DisposeAfterDeviceLoss() { DisposeCore(true) }
  public func Dispose() { DisposeCore(false) }

  private func DisposeCore(lost bool) {
    if disposed { return }
    disposed = true
    if lost { deviceLost = true }
    uploads.Clear()
    dirtyPages.Clear()
    for i in 0 ... pages.Count { if pages[i].Active { RetirePage(i, completedSerial, lost) } }
    glyphs.Clear()
    pageById.Clear()
    if device != VkDevice.Null {
      for ch in chunks { DestroyChunk(ch) }
      chunks.Clear()
    }
  }
}
