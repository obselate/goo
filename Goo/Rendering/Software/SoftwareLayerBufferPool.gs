package Goo

import System
import System.Buffers
import System.Numerics

private struct SoftwareLayerState {
    internal var Capacity int32
    internal var Offset int32
    internal var Record LayerRecord
    internal var Region VulkanDamageRegion
    internal var Drawing VulkanDamageRegion
    internal var Dither Vector2
    internal var ClipDepth int32
}

private struct SoftwareLayerCapacity {
    internal var Width int32
    internal var Pixels int64
}

private struct SoftwareLayerBufferSlot {
    internal var Retained ([]uint32)?
    internal var Borrowed ([]uint32)?
}

private sealed class SoftwareLayerBufferPool {
    internal const RetainedPixelBudget int32 = 48 * 1024 * 1024 / 4
    internal const RootScratchSlot int32 = 8
    internal const BlurCaptureSlot int32 = 9
    internal const BlurHorizontalSlot int32 = 10
    private let slots []SoftwareLayerBufferSlot = [11]SoftwareLayerBufferSlot
    private var retainedPixels int32

    internal func Acquire(slot int32, count int32) []uint32 {
        if count == 0 { return Array.Empty[uint32]() }
        if let retained = slots[slot].Retained {
            if retained.Length >= count { return retained }
        }
        let previous = slots[slot].Retained?.Length ?? 0
        if count <= RetainedPixelBudget - retainedPixels + previous {
            let capacity = Math.Min(Math.Max(count, previous * 2), RetainedPixelBudget - retainedPixels + previous)
            let buffer = [capacity]uint32
            slots[slot].Retained = buffer
            retainedPixels += capacity - previous
            return buffer
        }
        if let borrowed = slots[slot].Borrowed {
            if borrowed.Length >= count { return borrowed }
            ArrayPool[uint32].Shared.Return(borrowed)
            slots[slot].Borrowed = nil
        }
        let buffer = ArrayPool[uint32].Shared.Rent(count)
        slots[slot].Borrowed = buffer
        return buffer
    }

    internal func EndFrame() {
        for slot in 0 ... slots.Length {
            if let borrowed = slots[slot].Borrowed {
                ArrayPool[uint32].Shared.Return(borrowed)
                slots[slot].Borrowed = nil
            }
        }
    }

    internal func Clear() {
        Array.Clear(slots)
        retainedPixels = 0
    }
}

private func IntersectPixels(a VulkanDamageRegion, b VulkanDamageRegion) VulkanDamageRegion {
    let x = Math.Max(a.X, b.X)
    let y = Math.Max(a.Y, b.Y)
    let width = Math.Min(a.Right, b.Right) - x
    let height = Math.Min(a.Bottom, b.Bottom) - y
    if width <= 0 || height <= 0 { return VulkanDamageRegion{} }
    return VulkanDamageRegion{X: x, Y: y, Width: width, Height: height}
}
