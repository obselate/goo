package Goo

import System
import System.Collections.Generic

private data struct PathStrokeMetricKey(Id uint64, Revision uint64, A float32, B float32, C float32, D float32) { }

private data struct PackedDashEntry(Offset int32, Total float32) { }

private unsafe class PathStrokeFrameSlot {
    internal var Buffers VulkanFrameBuffers
    internal var Lifecycle VulkanFrameSlotLifecycle
    internal var DescriptorGeneration uint64

    internal init(
        device VkDevice,
        dispatch VkDeviceDispatch,
        allocator VulkanMemoryAllocator,
        accounting VulkanObjectAccounting?
    ) {
        Buffers = VulkanFrameBuffers{
            Device: device,
            Dispatch: dispatch,
            Allocator: allocator,
            ObjectAccounting: accounting
        }
    }
}

internal unsafe class VulkanPathStrokeFrameData : IDisposable {
    shared {
        internal var MetricBuildCount uint64
    }

    private const RequestWords int32 = 8
    private const StyleWords int32 = 11
    private const InitialWordCapacity int32 = 256
    private const InitialRequestCapacity int32 = 16
    private const MaxRetainedStrokeWords int32 = 65536
    private const MaxRetainedRequests int32 = 1024
    private const InitialBufferBytes VkDeviceSize = 4096uL

    private let device VkDevice
    private let dispatch VkDeviceDispatch
    private let shared VulkanSharedPrimitiveState
    private let maxBytes uint64
    private let slots[]PathStrokeFrameSlot
    private var descriptors VulkanFrameDescriptorOwner
    private let metrics Dictionary[PathStrokeMetricKey, int32] = Dictionary[PathStrokeMetricKey, int32]()
    private let frameDashes Dictionary[DashPattern, PackedDashEntry] = Dictionary[DashPattern, PackedDashEntry]()
    private var words[]uint32 = [InitialWordCapacity]uint32
    private var requests[]int32 = [InitialRequestCapacity]int32
    private var requestEncodings[]PathBandEncoding? = [InitialRequestCapacity]PathBandEncoding?
    private var pathStyles[]uint32 = [InitialRequestCapacity]uint32
    private var maskStyles[]uint32 = [InitialRequestCapacity]uint32
    private var wordCount int32
    private var requestCount int32
    private var metricCount int32
    private var preparedSlot int32 = -1
    private var preparedBytes uint64
    private var disposed bool

    internal prop HasStrokes bool {
        get -> requestCount > 0
    }

    internal init(
        device VkDevice,
        dispatch VkDeviceDispatch,
        allocator VulkanMemoryAllocator,
        shared VulkanSharedPrimitiveState,
        slotCount int32,
        maxBytes uint64,
        accounting VulkanObjectAccounting?
    ) {
        this.device = device
        this.dispatch = dispatch
        this.shared = shared
        this.maxBytes = maxBytes
        slots = [slotCount]PathStrokeFrameSlot
        for index in 0 ... slots.Length {
            slots[index] = PathStrokeFrameSlot(device, dispatch, allocator, accounting)
        }
        descriptors = VulkanFrameDescriptorOwner{
            Device: device,
            Dispatch: dispatch,
            ObjectAccounting: accounting,
            Sets: [slotCount]VkDescriptorSet,
        }
    }

    internal func Begin(pathCount int32, maskCount int32) {
        if requestCount > 0 {
            Array.Clear(requestEncodings, 0, Math.Min(requestCount, requestEncodings.Length))
        }
        wordCount = 0
        requestCount = 0
        metricCount = 0
        metrics.Clear()
        frameDashes.Clear()
        if words.Length > MaxRetainedStrokeWords {
            words = [InitialWordCapacity]uint32
        }
        if requests.Length > MaxRetainedRequests {
            requests = [InitialRequestCapacity]int32
            requestEncodings = [InitialRequestCapacity]PathBandEncoding?
        }
        if pathStyles.Length > MaxRetainedRequests && pathCount <= MaxRetainedRequests {
            pathStyles = [Math.Max(InitialRequestCapacity, pathCount)]uint32
        } else {
            pathStyles = GrowArray(pathStyles, 0, pathCount, InitialRequestCapacity)
        }
        if maskStyles.Length > MaxRetainedRequests && maskCount <= MaxRetainedRequests {
            maskStyles = [Math.Max(InitialRequestCapacity, maskCount)]uint32
        } else {
            maskStyles = GrowArray(maskStyles, 0, maskCount, InitialRequestCapacity)
        }
    }

    internal func Add(
        index int32,
        mask bool,
        encoding PathBandEncoding,
        baseWord uint32,
        curves uint32,
        scaleX float32,
        scaleY float32,
        style PathStrokeStyle,
        transform PrimitiveTransform,
        dpiX float32,
        dpiY float32
    ) {
        let key = PathStrokeMetricKey(
            encoding.EncodingId,
            encoding.GeometryRevision,
            transform.A * scaleX / dpiX,
            transform.C * scaleY / dpiX,
            transform.B * scaleX / dpiY,
            transform.D * scaleY / dpiY
        )
        let request = if metrics.TryGetValue(key, out var existing) {
            existing
        } else {
            let offset = Reserve(RequestWords)
            words[offset] = baseWord
            words[offset + 1] = 0u
            let xx = float64(key.A) * float64(key.A) + float64(key.C) * float64(key.C)
            let yy = float64(key.B) * float64(key.B) + float64(key.D) * float64(key.D)
            let xy = float64(key.A) * float64(key.B) + float64(key.C) * float64(key.D)
            words[offset + 3] = Bits(xx == yy && xy == 0.0 ? float32(Math.Sqrt(xx)) : 0.0F)
            words[offset + 4] = Bits(key.A)
            words[offset + 5] = Bits(key.B)
            words[offset + 6] = Bits(key.C)
            words[offset + 7] = Bits(key.D)
            requests = GrowArray(requests, requestCount, requestCount + 1, InitialRequestCapacity)
            requestEncodings = GrowArray(requestEncodings, requestCount, requestCount + 1, InitialRequestCapacity)
            requests[requestCount] = offset
            requestEncodings[requestCount] = encoding
            requestCount++
            metrics.Add(key, offset)
            offset
        }
        if (style.Start != 0.0F || style.End != 1.0F || (style.Dashes?.Intervals.Count ?? 0) != 0)
            && words[request + 3] == 0u && words[request + 1] == 0u {
            words[request + 1] = curves
            metricCount++
        }
        let offset = Reserve(StyleWords)
        words[offset] = uint32(request)
        words[offset + 1] = 0u
        words[offset + 2] = 0u
        words[offset + 3] = uint32(int32(style.Cap))
        words[offset + 4] = Bits(style.Width)
        words[offset + 5] = Bits(style.MiterLimit)
        words[offset + 6] = Bits(style.Start)
        words[offset + 7] = Bits(style.End)
        words[offset + 8] = 0u
        words[offset + 9] = 0u
        words[offset + 10] = uint32(int32(style.Join))
        if let pattern = style.Dashes {
            let packed = PackDashes(pattern)
            words[offset + 1] = uint32(packed.Offset)
            words[offset + 2] = uint32(pattern.Intervals.Count)
            words[offset + 8] = Bits(float32(pattern.Offset))
            words[offset + 9] = Bits(packed.Total)
        }
        if mask {
            maskStyles[index] = uint32(offset + 1)
        } else {
            pathStyles[index] = uint32(offset + 1)
        }
    }

    private func PackDashes(pattern DashPattern) PackedDashEntry {
        if frameDashes.TryGetValue(pattern, out var found) {
            return found
        }
        let cached = pattern.ResolveStrokeWords()
        let count = cached.Words.Length
        let offset = Reserve(count)
        Array.Copy(cached.Words, 0, words, offset, count)
        let entry = PackedDashEntry(offset, cached.Total)
        frameDashes.Add(pattern, entry)
        return entry
    }

    internal func FinishPrepare(slotIndex int32, completed uint64) {
        if requestCount == 0 { return }
        let slot = slots[slotIndex]
        slot.Lifecycle.Collect(completed)
        if slot.Lifecycle.LastUseSerial > completed || slot.Lifecycle.Prepared {
            throw InvalidOperationException("Vulkan stroke frame slot is still in use")
        }
        var totalWords = uint64(wordCount)
        for index in 0 ... requestCount {
            let offset = requests[index]
            words[offset + 2] = uint32(totalWords)
            if words[offset + 1] != 0u {
                totalWords += uint64(words[offset + 1]) * 2uL + 1uL
            }
        }
        if totalWords > maxBytes / 4uL || totalWords > uint64(Int32.MaxValue) {
            throw InvalidOperationException("Vulkan stroke frame exceeds storage buffer capacity")
        }
        if int32(totalWords) > words.Length {
            words = GrowArray(words, wordCount, int32(totalWords), InitialWordCapacity)
        }
        for index in 0 ... requestCount {
            let offset = requests[index]
            let count = int32(words[offset + 1])
            if count <= 0 { continue }
            let encoding = requestEncodings[index]!!
            let destination = int32(words[offset + 2])
            let m0 = float64(BitConverter.Int32BitsToSingle(int32(words[offset + 4])))
            let m1 = float64(BitConverter.Int32BitsToSingle(int32(words[offset + 5])))
            let m2 = float64(BitConverter.Int32BitsToSingle(int32(words[offset + 6])))
            let m3 = float64(BitConverter.Int32BitsToSingle(int32(words[offset + 7])))
            var prefix = 0.0F
            for curveIndex in 0 ... count {
                encoding.GetCurve(curveIndex, out var x0, out var y0, out var cx, out var cy, out var x1, out var y1, out var flags)
                let distance = if (flags & PathBandEncoding.CurveFlagSyntheticClose) == 0u {
                    let dcx = float64(cx - x0)
                    let dcy = float64(cy - y0)
                    let dx1 = float64(x1 - x0)
                    let dy1 = float64(y1 - y0)
                    float32(PathCurves.QuadraticArcLength(
                        0.0, 0.0,
                        m0 * dcx + m1 * dcy, m2 * dcx + m3 * dcy,
                        m0 * dx1 + m1 * dy1, m2 * dx1 + m3 * dy1
                    ))
                } else {
                    0.0F
                }
                words[destination + curveIndex * 2] = Bits(prefix)
                words[destination + curveIndex * 2 + 1] = Bits(distance)
                prefix += distance
            }
            words[destination + count * 2] = Bits(prefix)
            MetricBuildCount++
        }
        preparedBytes = totalWords * 4uL
        slot.Buffers.EnsureMappedCapacity(preparedBytes, InitialBufferBytes, uint32(VkConstants.VK_BUFFER_USAGE_STORAGE_BUFFER_BIT))
        if descriptors.Pool == VkDescriptorPool.Null {
            CreateDescriptors()
        }
        if slot.DescriptorGeneration != slot.Buffers.Generation {
            VulkanDescriptorFactory.WriteStorageBuffer(
                device,
                dispatch,
                descriptors.Sets[slotIndex],
                0u,
                slot.Buffers.Buffer,
                0uL,
                VkDeviceSize(VkConstants.VK_WHOLE_SIZE)
            )
            slot.DescriptorGeneration = slot.Buffers.Generation
        }
        fixed source *uint32 = words {
            Buffer.MemoryCopy(source, slot.Buffers.Mapped, int64(slot.Buffers.Capacity), int64(preparedBytes))
        }
        let result = slot.Buffers.Flush(0uL, preparedBytes)
        if result != VkConstants.VK_SUCCESS {
            throw InvalidOperationException("Vulkan stroke constants flush failed")
        }
        slot.Lifecycle.Begin()
        preparedSlot = slotIndex
    }

    internal func Record(commandBuffer VkCommandBuffer) {
        if preparedSlot < 0 { return }
        slots[preparedSlot].Lifecycle.Record(commandBuffer)
    }

    internal func StyleOffset(index int32, mask bool) uint32 -> mask ? maskStyles[index] : pathStyles[index]

    internal func Bind(commandBuffer VkCommandBuffer, layout VkPipelineLayout, set uint32) {
        if preparedSlot < 0 {
            throw InvalidOperationException("Vulkan stroke constants are not prepared")
        }
        descriptors.Bind(preparedSlot, commandBuffer, layout, set)
    }

    internal func ValidateSubmission(serial uint64) {
        if preparedSlot < 0 { return }
        let slot = slots[preparedSlot]
        if serial == 0uL || !slot.Lifecycle.Prepared || !slot.Lifecycle.Recorded {
            throw InvalidOperationException("Vulkan stroke frame submission is not prepared")
        }
    }

    internal func MarkSubmitted(slotIndex int32, serial uint64) {
        let slot = slots[slotIndex]
        if slot.Lifecycle.Prepared {
            slot.Lifecycle.AcceptSubmission(serial)
        }
        if preparedSlot == slotIndex {
            preparedSlot = -1
        }
    }

    internal func Abort(slotIndex int32) {
        if slots[slotIndex].Lifecycle.Prepared {
            slots[slotIndex].Lifecycle.Abort()
        }
        if preparedSlot == slotIndex {
            preparedSlot = -1
        }
    }

    internal func Collect(completed uint64) {
        for slot in slots {
            slot.Lifecycle.Collect(completed)
        }
    }

    internal func DisposeAfterDeviceLoss() {
        for slot in slots {
            slot.Lifecycle.Reset()
        }
        preparedSlot = -1
        Dispose()
    }

    public func Dispose() {
        if disposed { return }
        for slot in slots {
            if slot.Lifecycle.Prepared || slot.Lifecycle.Submitted || slot.Lifecycle.LastUseSerial != 0uL {
                throw InvalidOperationException("Vulkan stroke frame data is still in use")
            }
        }
        disposed = true
        descriptors.Destroy()
        for slot in slots {
            slot.Buffers.Destroy()
        }
    }

    private func CreateDescriptors() {
        let count = slots.Length
        let layouts *VkDescriptorSetLayout = stackalloc[2]VkDescriptorSetLayout
        for index in 0 ... count {
            layouts[index] = shared.StrokeDescriptorSetLayout
        }
        var size = VkDescriptorPoolSize{
            _type: VkConstants.VK_DESCRIPTOR_TYPE_STORAGE_BUFFER,
            descriptorCount: uint32(count)
        }
        fixed setPointer *VkDescriptorSet = descriptors.Sets {
            descriptors.Adopt(
                VulkanDescriptorFactory.CreatePoolAndAllocate(
                    device,
                    dispatch,
                    descriptors.ObjectAccounting,
                    &size,
                    1u,
                    layouts,
                    uint32(count),
                    setPointer
                )
            )
        }
    }

    private func Reserve(count int32) int32 {
        if count < 0 || uint64(wordCount) + uint64(count) > maxBytes / 4uL {
            throw InvalidOperationException("Vulkan stroke constants exceed storage buffer capacity")
        }
        let offset = wordCount
        words = GrowArray(words, wordCount, wordCount + count, InitialWordCapacity)
        wordCount += count
        return offset
    }

    private func Bits(value float32) uint32 -> uint32(BitConverter.SingleToInt32Bits(value))
}
