package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import System.Threading

internal unsafe partial class VulkanImageResources {
    private var externalFrameCount int32
    private var externalSlots List[int32]?

    internal func ReserveExternalFrame() bool {
        if Interlocked.Increment(ref externalFrameCount) <= GpuSurfaceSession.FrameCapacity { return true }
        Interlocked.Decrement(ref externalFrameCount)
        return false
    }

    internal func ReleaseExternalFrame() { Interlocked.Decrement(ref externalFrameCount) }

    internal func RegisterExternal(id ResourceId, source VulkanResourceSource, samplerId ResourceId,
        frame GpuSurfaceFrameLease) VulkanImageResourceLookup {
        EnsureOpen()
        ValidateImageId(id)
        ValidateSamplerId(samplerId)
        if frame.Terminal || frame.Session.IsClosed || frame.Texture.Native.Runtime.Runtime.Generation != generation {
            return VulkanImageResourceLookup{}
        }
        let existing = FindExactIndex(id)
        if existing >= 0 {
            if !entries[existing].GpuPublished { entries[existing] = PublishCompletedImage(existing, entries[existing]) }
            return Lookup(existing, samplerId, VulkanImageSamplerMode.Linear)
        }
        let bytes = uint64(frame.Texture.Width) * uint64(frame.Texture.Height) * 4uL
        let index = EnsureEmptyIndex()
        let logical = PrepareLogicalRegistration(id, source)
        frame.Retain()
        var entry = VulkanImageResourceEntry{
            Id: id, ProviderId: source.ProviderId, SourceId: source.SourceId,
            Width: uint32(frame.Width), Height: uint32(frame.Height), Bytes: bytes, ResidentBytes: bytes,
            SamplerId: samplerId, SamplerMode: VulkanImageSamplerMode.Linear,
            State: VulkanImageResourceState.Resident, Image: frame.Texture.Native.Image,
            ImageView: if frame.Description.AlphaMode == GpuSurfaceAlphaMode.Opaque { frame.Texture.Native.OpaqueView } else { frame.Texture.Native.View },
            External: frame,
            ImageLayout: VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL, LastTouch: TouchValue(),
        }
        CommitLogicalRegistration(logical, index, id, bytes, source, false)
        entries[index] = entry
        IndexExactSlot(id, index)
        externalSlots ??= List[int32](GpuSurfaceSession.FrameCapacity)
        externalSlots?.Add(index)
        if index >= entryLimit { entryLimit = index + 1 }
        liveCount++
        residentBytes += bytes
        entry = PublishCompletedImage(index, entry)
        entries[index] = entry
        return Lookup(index, samplerId, VulkanImageSamplerMode.Linear)
    }

    internal func RecordExternalAcquires(command VkCommandBuffer) {
        guard let slots = externalSlots else { return }
        for position in 0 ... slots.Count {
            let entry = entries[slots[position]]
            if entry.RecordingUseCount == 0 { continue }
            guard let frame = entry.External else { continue }
            if frame.Acquired || frame.AcquireCommand == command { continue }
            GpuSurfaceSession.RecordOwnership(command, dispatch, frame,
                frame.Texture.Native.Runtime.Runtime.GraphicsFamilyIndex, true)
            frame.AcquireCommand = command
        }
    }

    internal func AppendExternalWaits(mailbox VulkanQueueMailbox, command VkCommandBuffer) {
        guard let slots = externalSlots else { return }
        for position in 0 ... slots.Count {
            let entry = entries[slots[position]]
            guard let frame = entry.External else { continue }
            if frame.AcquireCommand == command && !frame.Acquired && frame.ReadySemaphore != VkSemaphore.Null {
                mailbox.AddExternalWait(frame.ReadySemaphore, unchecked(uint64(frame.Sync.Value)), frame)
            }
        }
    }

    internal func AcceptExternalAcquires(command VkCommandBuffer, serial uint64) {
        guard let slots = externalSlots else { return }
        for position in 0 ... slots.Count {
            let entry = entries[slots[position]]
            guard let frame = entry.External else { continue }
            if frame.AcquireCommand == command && !frame.Acquired {
                frame.Acquired = true
                frame.LastUse = serial
            }
        }
    }

    internal func CollectCompletedExternal() {
        var runtime VulkanSharedLease?
        guard let slots = externalSlots else { return }
        for position in 0 ... slots.Count {
            let entry = entries[slots[position]]
            if let frame = entry.External {
                runtime = frame.Texture.Native.Runtime
                if frame.Retiring && !entry.PendingRetire && entry.State != VulkanImageResourceState.Retiring {
                    Retire(entry.Id, generation, highestCompletedFence)
                }
            }
        }
        if let current = runtime {
            if current.Runtime.GetCompletedGraphicsSubmissionSerial(out var completed) == VkConstants.VK_SUCCESS { Collect(completed) }
        }
    }

    internal func RemoveExternalSession(session GpuSurfaceSession, lost bool) {
        for index in 0 ... entries.Length {
            let entry = entries[index]
            guard let frame = entry.External else { continue }
            if !Object.ReferenceEquals(frame.Session, session) { continue }
            if entry.RecordingUseCount != 0 && !lost { throw InvalidOperationException("GPU surface still has an unsubmitted recording") }
            let logical = LogicalIndexForPhysical(index, entry)
            if entry.State != VulkanImageResourceState.Retiring {
                if entry.GpuPublished {
                    RetireDescriptors(entry, RetireFence(entry, entry.LastUseFence), lost)
                } else if let allocation = entry.Allocation {
                    allocator.Retire(allocation)
                }
                RetireLogical(logical)
            } else if lost && entry.GpuPublished {
                RetireDescriptors(entry, RetireFence(entry, entry.LastUseFence), true)
            }
            frame.Release()
            externalSlots?.Remove(index)
            CompleteLogicalRetirement(logical, entry)
            currentReferenceCounts[index] = 0
            RemoveExactSlot(entry.Id, index)
            entries[index] = VulkanImageResourceEntry{}
            liveCount--
            residentBytes -= entry.ResidentBytes
        }
    }

    internal func RegisterColorAtlasPage(
        id ResourceId,
        providerId uint64,
        sourceId uint64,
        samplerId ResourceId,
        image VkImage,
        view VkImageView,
        width uint32,
        height uint32) VulkanImageResourceLookup {
        EnsureOpen()
        ValidateImageId(id)
        ValidateSamplerId(samplerId)
        if image == VkImage.Null || view == VkImageView.Null || width == 0u || height == 0u {
            return VulkanImageResourceLookup{}
        }
        let existing = FindExactIndex(id)
        if existing >= 0 {
            if !entries[existing].GpuPublished {
                entries[existing] = PublishCompletedImage(existing, entries[existing])
            }
            return Lookup(existing, samplerId, VulkanImageSamplerMode.Linear)
        }
        let bytes = uint64(width) * uint64(height) * 4uL
        let source = VulkanResourceSource{
            ProviderId: providerId,
            SourceId: sourceId,
            Version: id.Version,
            Bytes: bytes,
        }
        let index = EnsureEmptyIndex()
        let logical = PrepareLogicalRegistration(id, source)
        var entry = VulkanImageResourceEntry{
            Id: id,
            ProviderId: providerId,
            SourceId: sourceId,
            Width: width,
            Height: height,
            Bytes: bytes,
            ResidentBytes: bytes,
            SamplerId: samplerId,
            SamplerMode: VulkanImageSamplerMode.Linear,
            State: VulkanImageResourceState.Resident,
            AtlasOwned: true,
            Image: image,
            ImageView: view,
            ImageLayout: VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
            LastTouch: TouchValue(),
        }
        CommitLogicalRegistration(logical, index, id, bytes, source, false)
        entries[index] = entry
        IndexExactSlot(id, index)
        if index >= entryLimit { entryLimit = index + 1 }
        liveCount++
        residentBytes += bytes
        entry = PublishCompletedImage(index, entry)
        entries[index] = entry
        return Lookup(index, samplerId, VulkanImageSamplerMode.Linear)
    }

    internal func RemoveColorAtlasPage(id ResourceId, retireFence uint64, lost bool = false) {
        if disposed || !id.IsValid {
            return
        }
        let index = FindExactIndex(id)
        if index < 0 {
            return
        }
        let entry = entries[index]
        if !entry.AtlasOwned {
            return
        }
        if entry.RecordingUseCount != 0 && !lost {
            return
        }
        let logical = LogicalIndexForPhysical(index, entry)
        let safeFence = RetireFence(entry, retireFence)
        var updated = entry
        if entry.State != VulkanImageResourceState.Retiring {
            if entry.GpuPublished {
                RetireDescriptors(entry, safeFence, lost)
            } else if let allocation = entry.Allocation {
                allocator.Retire(allocation)
            }
            RetireLogical(logical)
        } else if lost && entry.GpuPublished {
            RetireDescriptors(entry, safeFence, true)
        }
        updated.State = VulkanImageResourceState.Retiring
        updated.RetireFence = safeFence
        updated.DropLogicalOnRetire = true
        if lost {
            CompleteLogicalRetirement(logical, updated)
            currentReferenceCounts[index] = 0
            RemoveExactSlot(entry.Id, index)
            entries[index] = VulkanImageResourceEntry{}
            liveCount--
            residentBytes -= entry.ResidentBytes
        } else {
            entries[index] = updated
        }
    }
}
