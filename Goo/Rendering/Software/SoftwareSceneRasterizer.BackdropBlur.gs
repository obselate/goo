package Goo

import System
import System.Numerics
import System.Runtime.CompilerServices
import System.Runtime.InteropServices

private struct SoftwareBlurTap {
    internal var Offset int32
    internal var Weight float32
}

private struct SoftwareBackdropCacheEntry {
    internal var Buffer ([]uint32)?
    internal var Capture VulkanDamageRegion
    internal var Area VulkanDamageRegion
    internal var Sigma Vector2
    internal var Valid bool
}

private sealed class SoftwareBackdropBlur {
    private const MaxMipLevels int32 = 5
    private const CacheBudget int32 = 16 * 1024 * 1024 / 4
    private let cache []SoftwareBackdropCacheEntry = [16]SoftwareBackdropCacheEntry
    private let verticalTaps []SoftwareBlurTap = [MaxTaps]SoftwareBlurTap
    private var cachePixels int32
    private var filtered []uint32 = Array.Empty[uint32]()
    private var sigma Vector2
    internal const MaxTaps int32 = 18
    private let horizontalTaps []SoftwareBlurTap = [MaxTaps]SoftwareBlurTap
    private let offsetsX []float32 = [9]float32
    private let offsetsY []float32 = [9]float32
    private let weightsX []float32 = [9]float32
    private let weightsY []float32 = [9]float32
    private var countX int32
    private var countY int32
    private var pixels []uint32 = Array.Empty[uint32]()
    private var horizontal []uint32 = Array.Empty[uint32]()
    private var horizontalStart int32
    private var horizontalCount int32
    private var mipRow []Vector4 = Array.Empty[Vector4]()
    private var xTapOffsets []int32 = Array.Empty[int32]()
    private var xTapWeights []float32 = Array.Empty[float32]()
    private var xTapCounts []int32 = Array.Empty[int32]()
    private var capture VulkanDamageRegion
    private var backingWidth int32
    private var backingHeight int32
    private var level int32
    private var scale int32
    private var mipOffset int32
    private var mipWidth int32
    private var mipHeight int32
    private var texelScale Vector2
    private var minSample Vector2
    private var maxSample Vector2
    internal var Area VulkanDamageRegion
    internal var Record BackdropBlurRecord

    internal func Prepare(record BackdropBlurRecord, extent VulkanDamageRegion, dpi Vector2,
        pool SoftwareLayerBufferPool) VulkanDamageRegion {
        Record = record
        capture = VulkanDamageRegion{}
        filtered = Array.Empty[uint32]()
        Area = IntersectPixels(extent, SoftwareRasterBand.BoundsPixels(record.Bounds, true))
        let sigmaX = record.Sigma * dpi.X
        let sigmaY = record.Sigma * dpi.Y
        sigma = Vector2(sigmaX, sigmaY)
        if Area.IsEmpty || record.Opacity <= 0.0F || (sigmaX <= 0.05F && sigmaY <= 0.05F) {
            return capture
        }
        capture = IntersectPixels(extent, VulkanDamageRegion{
            X: int32(record.OriginX), Y: int32(record.OriginY),
            Width: int32(record.ExtentWidth), Height: int32(record.ExtentHeight),
        })
        if capture.IsEmpty {
            capture = VulkanDamageRegion{
                X: Math.Clamp(int32(MathF.Floor(record.Bounds.X)), extent.X, extent.Right - 1),
                Y: Math.Clamp(int32(MathF.Floor(record.Bounds.Y)), extent.Y, extent.Bottom - 1),
                Width: 1, Height: 1,
            }
        }
        backingWidth = capture.Width < 16 ? capture.Width : (capture.Width + 15) & ~15
        backingHeight = capture.Height < 16 ? capture.Height : (capture.Height + 15) & ~15
        let sigmaSquaredX = sigmaX * sigmaX
        let sigmaSquaredY = sigmaY * sigmaY
        var varianceX = 0.0F
        var varianceY = 0.0F
        level = 0
        scale = 1
        while level + 1 < MaxMipLevels && (backingWidth > scale || backingHeight > scale) {
            let residualX = MathF.Sqrt(sigmaSquaredX - varianceX) / float32(scale)
            let residualY = MathF.Sqrt(sigmaSquaredY - varianceY) / float32(scale)
            if MathF.Max(residualX, residualY) <= 1.45F { break }
            let step = 0.75F * float32(scale * scale)
            let nextX = varianceX + step
            let nextY = varianceY + step
            if nextX > sigmaSquaredX && nextY > sigmaSquaredY { break }
            varianceX = MathF.Min(sigmaSquaredX, nextX)
            varianceY = MathF.Min(sigmaSquaredY, nextY)
            level++
            scale *= 2
        }
        countX = ComputeKernel(MathF.Sqrt(sigmaSquaredX - varianceX) / float32(scale), offsetsX, weightsX)
        countY = ComputeKernel(MathF.Sqrt(sigmaSquaredY - varianceY) / float32(scale), offsetsY, weightsY)
        texelScale = Vector2(float32(Math.Max(1, backingWidth >> level)) / float32(backingWidth),
            float32(Math.Max(1, backingHeight >> level)) / float32(backingHeight))
        let halfScale = float32(scale) * 0.5F
        minSample = texelScale * halfScale - Vector2(0.5F)
        let content = Vector2(float32(capture.Width), float32(capture.Height))
        maxSample = Vector2.Max(minSample, (content - Vector2(halfScale)) * texelScale - Vector2(0.5F))
        for index in 1 ... countX { offsetsX[index] *= float32(scale) * texelScale.X }
        for index in 1 ... countY { offsetsY[index] *= float32(scale) * texelScale.Y }
        let baseArea = checked(capture.Width * capture.Height)
        let nextArea = level == 0 ? 0 : (ValidExtent(capture.Width, backingWidth, 1) *
            ValidExtent(capture.Height, backingHeight, 1))
        pixels = pool.Acquire(SoftwareLayerBufferPool.BlurCaptureSlot, checked(baseArea + nextArea))
        return capture
    }

    internal func CaptureSegment() ArraySegment[uint32] -> ArraySegment[uint32](pixels, 0, capture.Width * capture.Height)

    internal func Release() {
        pixels = Array.Empty[uint32]()
        horizontal = Array.Empty[uint32]()
        filtered = Array.Empty[uint32]()
    }

    internal func Build(pool SoftwareLayerBufferPool, index int32) {
        let slot = index % cache.Length
        let source = CaptureSegment().AsSpan()
        let area = Area.Width * Area.Height
        let required = int64(source.Length) + int64(area) * 5L
        let cached = cache[slot]
        if let buffer = cached.Buffer {
            if cached.Valid && cached.Sigma == sigma && SameRegion(cached.Capture, capture) &&
                SameRegion(cached.Area, Area) && source.SequenceEqual(ReadOnlySpan[uint32](buffer, 0, source.Length)) {
                filtered = buffer
                return
            }
        }
        if required <= CacheBudget {
            var previous = cached.Buffer?.Length ?? 0
            if required > CacheBudget - cachePixels + previous {
                for other in 0 ... cache.Length {
                    if other == slot { continue }
                    if let otherBuffer = cache[other].Buffer {
                        cachePixels -= otherBuffer.Length
                        cache[other] = SoftwareBackdropCacheEntry{}
                        if required <= CacheBudget - cachePixels + previous { break }
                    }
                }
            }
            if required <= CacheBudget - cachePixels + previous {
                filtered = previous >= required ? cached.Buffer!! : [int32(required)]uint32
                cachePixels += filtered.Length - previous
                cache[slot] = SoftwareBackdropCacheEntry{Buffer: filtered, Capture: capture, Area: Area, Sigma: sigma}
                source.CopyTo(Span[uint32](filtered, 0, source.Length))
            }
        }
        BuildMip()
        BuildHorizontal(pool)
        if filtered.Length > 0 {
            FilterBackdrop(source.Length, area)
            cache[slot].Valid = true
        }
    }

    internal func ClearCache() {
        Array.Clear(cache)
        cachePixels = 0
    }

    private func FilterBackdrop(inputCount int32, area int32) {
        let unpacked = MemoryMarshal.Cast[uint32, Vector4](Span[uint32](filtered, inputCount, area * 4))
        let packed = Span[uint32](filtered, inputCount + area * 4, area)
        let values = MemoryMarshal.Cast[uint32, Vector4](HorizontalSegment().AsSpan())
        for y in Area.Y ... Area.Bottom {
            let count = VerticalTaps(y, verticalTaps)
            let offset = (y - Area.Y) * Area.Width
            for x in 0 ... Area.Width {
                let color = SampleVertical(values, verticalTaps, count, x)
                unpacked[offset + x] = color
                packed[offset + x] = SoftwareRasterBand.Encode(color)
            }
        }
    }

    internal func FilteredSegment() ArraySegment[uint32] {
        if filtered.Length == 0 { return ArraySegment[uint32].Empty }
        return ArraySegment[uint32](filtered, capture.Width * capture.Height, Area.Width * Area.Height * 4)
    }

    internal func PackedSegment() ArraySegment[uint32] {
        if filtered.Length == 0 { return ArraySegment[uint32].Empty }
        let area = Area.Width * Area.Height
        return ArraySegment[uint32](filtered, capture.Width * capture.Height + area * 4, area)
    }

    private func BuildMip() {
        mipOffset = 0
        mipWidth = capture.Width
        mipHeight = capture.Height
        let alternate = mipWidth * mipHeight
        for next in 1 ... (level + 1) {
            let width = ValidExtent(capture.Width, backingWidth, next)
            let height = ValidExtent(capture.Height, backingHeight, next)
            let ratioX = float32(Math.Max(1, backingWidth >> (next - 1))) / float32(Math.Max(1, backingWidth >> next))
            let ratioY = float32(Math.Max(1, backingHeight >> (next - 1))) / float32(Math.Max(1, backingHeight >> next))
            let destination = mipOffset == 0 ? alternate : 0
            if ratioX == 2.0F && ratioY == 2.0F {
                Downsample(width, height, destination)
            } else {
                for y in 0 ... height {
                    let sy = (float32(y) + 0.5F) * ratioY - 0.5F
                    for x in 0 ... width {
                        let sx = (float32(x) + 0.5F) * ratioX - 0.5F
                        let sum = Bilinear(sx - 0.75F, sy - 0.75F) + Bilinear(sx + 0.75F, sy - 0.75F)
                            + Bilinear(sx - 0.75F, sy + 0.75F) + Bilinear(sx + 0.75F, sy + 0.75F)
                        pixels[destination + y * width + x] = SoftwareRasterBand.Encode(sum * 0.25F)
                    }
                }
            }
            mipOffset = destination
            mipWidth = width
            mipHeight = height
        }
    }

    private func Downsample(width int32, height int32, destination int32) {
        for y in 0 ... height {
            let a = mipOffset + Math.Max(0, y * 2 - 1) * mipWidth
            let b = mipOffset + y * 2 * mipWidth
            let c = mipOffset + Math.Min(mipHeight - 1, y * 2 + 1) * mipWidth
            let d = mipOffset + Math.Min(mipHeight - 1, y * 2 + 2) * mipWidth
            let row = destination + y * width
            for x in 0 ... width {
                let left = Math.Max(0, x * 2 - 1)
                let center = x * 2
                let right = Math.Min(mipWidth - 1, center + 1)
                let far = Math.Min(mipWidth - 1, center + 2)
                let sum = MipRow(a, left, center, right, far) + MipRow(d, left, center, right, far)
                    + (MipRow(b, left, center, right, far) + MipRow(c, left, center, right, far)) * 3uL
                let rounded = (((sum + 0x001F001F001F001FuL + ((sum >> 6) & 0x0001000100010001uL)) >> 6) &
                    0x00FF00FF00FF00FFuL)
                pixels[row + x] = uint32(rounded) | (uint32(rounded >> 32) << 8)
            }
        }
    }

    private func MipRow(row int32, left int32, center int32, right int32, far int32) uint64 ->
        WidePixel(pixels[row + left]) + WidePixel(pixels[row + far])
            + (WidePixel(pixels[row + center]) + WidePixel(pixels[row + right])) * 3uL

    private func BuildHorizontal(pool SoftwareLayerBufferPool) {
        let width = Area.Width
        let y0 = SampleAxis(Area.Y, capture.Y, texelScale.Y)
        let y1 = SampleAxis(Area.Bottom - 1, capture.Y, texelScale.Y)
        let reach = countY > 1 ? offsetsY[countY - 2] : 0.0F
        let top = int32(ClampTap(y0 - reach, minSample.Y, maxSample.Y, mipHeight))
        let bottom = Math.Min(mipHeight, int32(ClampTap(y1 + reach, minSample.Y, maxSample.Y, mipHeight)) + 2)
        horizontalStart = top
        horizontalCount = checked(width * (bottom - top) * 4)
        horizontal = pool.Acquire(SoftwareLayerBufferPool.BlurHorizontalSlot, horizontalCount)
        let values = MemoryMarshal.Cast[uint32, Vector4](Span[uint32](horizontal, 0, horizontalCount))

        let maxTaps = MaxTaps
        let neededTaps = width * maxTaps
        if xTapOffsets.Length < neededTaps {
            xTapOffsets = [neededTaps]int32
            xTapWeights = [neededTaps]float32
        }
        if xTapCounts.Length < width { xTapCounts = [width]int32 }
        if mipRow.Length < mipWidth { mipRow = [mipWidth]Vector4 }
        for x in 0 ... width {
            let center = SampleAxis(x + Area.X, capture.X, texelScale.X)
            let count = BuildTaps(center, minSample.X, maxSample.X, mipWidth, countX,
                offsetsX, weightsX, horizontalTaps)
            xTapCounts[x] = count
            let baseTap = x * maxTaps
            for i in 0 ... count {
                xTapOffsets[baseTap + i] = horizontalTaps[i].Offset
                xTapWeights[baseTap + i] = horizontalTaps[i].Weight
            }
        }
        for y in top ... bottom {
            let row = mipOffset + y * mipWidth
            for mx in 0 ... mipWidth { mipRow[mx] = SoftwareRasterBand.Decode(pixels[row + mx]) }
            let dstRow = (y - top) * width
            for x in 0 ... width {
                let count = xTapCounts[x]
                let baseTap = x * maxTaps
                var color = Vector4.Zero
                for i in 0 ... count {
                    color += mipRow[xTapOffsets[baseTap + i]] * xTapWeights[baseTap + i]
                }
                values[dstRow + x] = color
            }
        }
    }

    internal prop HasCapture bool { get -> !capture.IsEmpty }

    internal func HorizontalSegment() ArraySegment[uint32] -> ArraySegment[uint32](horizontal, 0, horizontalCount)

    internal func VerticalTaps(y int32, taps []SoftwareBlurTap) int32 {
        let center = SampleAxis(y, capture.Y, texelScale.Y)
        let count = BuildTaps(center, minSample.Y, maxSample.Y, mipHeight, countY, offsetsY, weightsY, taps)
        for index in 0 ... count { taps[index].Offset = (taps[index].Offset - horizontalStart) * Area.Width }
        return count
    }

    private func Bilinear(x float32, y float32) Vector4 {
        let sx = Math.Clamp(x, 0.0F, float32(mipWidth - 1))
        let sy = Math.Clamp(y, 0.0F, float32(mipHeight - 1))
        let ix = int32(sx)
        let iy = int32(sy)
        let right = Math.Min(mipWidth - 1, ix + 1)
        let top = mipOffset + iy * mipWidth
        let bottom = mipOffset + Math.Min(mipHeight - 1, iy + 1) * mipWidth
        let u = sx - float32(ix)
        let a = Vector4.Lerp(SoftwareRasterBand.Decode(pixels[top + ix]),
            SoftwareRasterBand.Decode(pixels[top + right]), u)
        let b = Vector4.Lerp(SoftwareRasterBand.Decode(pixels[bottom + ix]),
            SoftwareRasterBand.Decode(pixels[bottom + right]), u)
        return Vector4.Lerp(a, b, sy - float32(iy))
    }

    shared {
        @MethodImpl(MethodImplOptions.AggressiveInlining)
        internal func SampleVertical(values ReadOnlySpan[Vector4], taps []SoftwareBlurTap, count int32,
            x int32) Vector4 {
            var color = Vector4.Zero
            for index in 0 ... count {
                let tap = taps[index]
                color += values[tap.Offset + x] * tap.Weight
            }
            return color
        }

        private func SameRegion(left VulkanDamageRegion, right VulkanDamageRegion) bool ->
            left.X == right.X && left.Y == right.Y && left.Width == right.Width && left.Height == right.Height

        private func WidePixel(pixel uint32) uint64 ->
            uint64(pixel & 0x00FF00FFu) | (uint64((pixel >> 8) & 0x00FF00FFu) << 32)

        private func SampleAxis(coordinate int32, origin int32, scale float32) float32 ->
            (float32(coordinate - origin) + 0.5F) * scale - 0.5F

        private func ClampTap(value float32, minimum float32, maximum float32, extent int32) float32 ->
            Math.Clamp(Math.Clamp(value, minimum, maximum), 0.0F, float32(extent - 1))

        private func BuildTaps(center float32, minimum float32, maximum float32, extent int32, count int32,
            offsets []float32, weights []float32, taps []SoftwareBlurTap) int32 {
            var written = 0
            for index in 0 ... count {
                let position = ClampTap(center + offsets[index], minimum, maximum, extent)
                let texel = int32(position)
                let fraction = position - float32(texel)
                let weight = weights[index]
                taps[written] = SoftwareBlurTap{Offset: texel, Weight: weight * (1.0F - fraction)}
                written++
                if fraction > 0.0F {
                    taps[written] = SoftwareBlurTap{Offset: texel + 1, Weight: weight * fraction}
                    written++
                }
            }
            return written
        }

        private func ValidExtent(content int32, backing int32, level int32) int32 ->
            Math.Min(Math.Max(1, backing >> level), (content + (1 << level) - 1) >> level)

        private func ComputeKernel(sigma float32, offsets []float32, weights []float32) int32 {
            weights[0] = 1.0F
            var count = 1
            if sigma <= 0.05F { return count }
            var ratio = MathF.Exp(-0.5F / (sigma * sigma))
            let ratioStep = ratio * ratio
            var weight = 1.0F
            var total = 1.0F
            let limit = MathF.Min(sigma * 3.0F, 8.0F)
            var near = 1
            while float32(near) <= limit {
                weight *= ratio
                ratio *= ratioStep
                let a = weight
                weight *= ratio
                ratio *= ratioStep
                let pair = a + weight
                if pair <= 0.0F { break }
                let offset = (float32(near) * a + float32(near + 1) * weight) / pair
                offsets[count] = offset
                offsets[count + 1] = -offset
                weights[count] = pair
                weights[count + 1] = pair
                count += 2
                total += 2.0F * pair
                near += 2
            }
            for index in 0 ... count { weights[index] /= total }
            return count
        }
    }
}

private sealed partial class SoftwareRasterBand {
    private let blurTaps []SoftwareBlurTap = [SoftwareBackdropBlur.MaxTaps]SoftwareBlurTap

    private func DrawBackdropBlur(pixels Span[uint32]) {
        if !blur.HasCapture { return }
        let record = blur.Record
        let area = blur.Area
        let region = IntersectPixels(damage, area)
        let cached = MemoryMarshal.Cast[uint32, Vector4](blur.FilteredSegment().AsSpan())
        let packed = blur.PackedSegment().AsSpan()
        let values = cached.IsEmpty ? MemoryMarshal.Cast[uint32, Vector4](blur.HorizontalSegment().AsSpan()) : ReadOnlySpan[Vector4]()
        for y in region.Y ... region.Bottom {
            CompositeInterior(region.X, region.Right, y, out var fullStart, out var fullEnd)
            let row = pixels.Slice(RowOffset(y, region.X), region.Width)
            let count = cached.IsEmpty ? blur.VerticalTaps(y, blurTaps) : 0
            let first = region.X - area.X
            let offset = (y - area.Y) * area.Width + first
            if !packed.IsEmpty && record.Opacity >= 0.9999F && fullStart < fullEnd {
                let start = fullStart - region.X
                let length = fullEnd - fullStart
                packed.Slice(offset + start, length).CopyTo(row.Slice(start, length))
            }
            for index in 0 ... region.Width {
                let x = region.X + index
                if !packed.IsEmpty && record.Opacity >= 0.9999F && x >= fullStart && x < fullEnd { continue }
                let mask = x >= fullStart && x < fullEnd ? record.Opacity : record.Opacity * CompositeCoverage(x, y)
                if mask <= 0.0F { continue }
                let blurred = if cached.IsEmpty {
                    SoftwareBackdropBlur.SampleVertical(values, blurTaps, count, first + index)
                } else { cached[offset + index] }
                row[index] = Encode(mask >= 0.9999F ? blurred : Vector4.Lerp(Decode(row[index]), blurred, mask))
            }
        }
    }
}
