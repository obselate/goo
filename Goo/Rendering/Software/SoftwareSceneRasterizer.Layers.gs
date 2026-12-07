package Goo

import System
import System.Numerics
import System.Runtime.InteropServices

internal sealed partial class SoftwareSceneRasterizer {
    private let layerBuffers SoftwareLayerBufferPool = SoftwareLayerBufferPool()
    private var backdropBlur SoftwareBackdropBlur?
    private let layerBandRows []int32 = [MaxWorkers + 1]int32
    private let previousBandRows []int32 = [MaxWorkers + 1]int32
    private var layerRowWork []int64 = Array.Empty[int64]()
    private var layerRecords []LayerRecord = Array.Empty[LayerRecord]()
    private var layerCapacities []SoftwareLayerCapacity = Array.Empty[SoftwareLayerCapacity]()
    private let bandCost []int64 = [MaxWorkers]int64
    private var balancedWork VulkanDamageRegion
    private var balancedBandCount int32
    private var balanceSamples int32
    private var balancedDrawCount int32

    private func ReplayRegion(frame SceneFrame, width int32, height int32, damage VulkanDamageRegion) VulkanDamageRegion {
        let viewport = VulkanDamageRegion{Width: width, Height: height}
        var work = damage
        if frame.BackdropBlurCount == 0 || (damage.Width == width && damage.Height == height) { return work }
        var changed = true
        while changed {
            changed = false
            for index in 0 ... frame.BackdropBlurCount {
                let blur = frame.BackdropBlur(index)
                let output = IntersectPixels(viewport, SoftwareRasterBand.BoundsPixels(blur.Bounds, true))
                let capture = IntersectPixels(viewport, VulkanDamageRegion{X: int32(blur.OriginX), Y: int32(blur.OriginY),
                    Width: int32(blur.ExtentWidth), Height: int32(blur.ExtentHeight)})
                if IntersectPixels(work, output).IsEmpty && IntersectPixels(work, capture).IsEmpty { continue }
                let expanded = unionSoftwareDamage(work, unionSoftwareDamage(capture, output))
                if expanded.X != work.X || expanded.Y != work.Y
                    || expanded.Width != work.Width || expanded.Height != work.Height {
                    work = expanded
                    changed = true
                }
            }
        }
        return work
    }

    private func RasterizeLayers(frame SceneFrame, scale Vector2, pixels SoftwarePixelBuffer, width int32, height int32,
        damage VulkanDamageRegion, work VulkanDamageRegion, images SoftwareImageScene?) {
        let useScratch = work.X != damage.X || work.Y != damage.Y
            || work.Width != damage.Width || work.Height != damage.Height
        let bands = int64(work.Width) * work.Height >= ParallelMinPixels ? Math.Min(workerCount, work.Height) : 1
        if layerRecords.Length < frame.LayerCount { layerRecords = [frame.LayerCount]LayerRecord }
        for index in 0 ... frame.DrawRefCount {
            let draw = frame.DrawRefs[index]
            if draw.Kind == SceneDrawKind.LayerBegin { layerRecords[draw.Index] = frame.Layer(draw.Index) }
        }
        let reserve = frame.BackdropBlurCount == 0 && bands > 1 ? LayerArenaCapacity(frame, work, bands) : -1L
        let prepareSpans = reserve >= 0L && reserve <= SoftwareLayerBufferPool.RetainedPixelBudget
        if !prepareSpans { balancedBandCount = 0 }
        BackdropBands(frame, work, bands, out var firstDependent, out var dependentBands)
        let arena = prepareSpans ? layerBuffers.Acquire(0, int32(reserve)) : nil

        while workers.Count < bands - 1 { workers.Add(SoftwareRasterWorker()) }
        let blur = backdropBlur ??= SoftwareBackdropBlur()
        let pixelCount = checked(width * height)
        let scratchWords = useScratch ? layerBuffers.Acquire(SoftwareLayerBufferPool.RootScratchSlot, pixelCount) : nil
        let root = useScratch ? SoftwarePixelBuffer.FromWords(scratchWords!!, pixelCount) : pixels
        try {
            let independentStart = dependentBands - 1
            var offset = 0
            for bandIndex in 0 ... bands {
                let outside = bandIndex - independentStart
                let rowBand = if bandIndex == bands - 1 { firstDependent + independentStart }
                    else if bandIndex < independentStart { firstDependent + bandIndex }
                    else { outside < firstDependent ? outside : outside + dependentBands }
                let y = layerBandRows[rowBand]
                let next = layerBandRows[rowBand + 1]
                let region = VulkanDamageRegion{X: work.X, Y: y, Width: work.Width, Height: next - y}
                let band = LayerBand(bandIndex, bands)
                band.Prepare(frame, text, paths, shadows, width, height, region, images, prepareSpans)
                let count = band.PrepareLayers(layerRecords, offset)
                band.SetLayerBuffer(arena ?? layerBuffers.Acquire(bandIndex, count))
                if arena != nil { offset += count }
            }

            for index in independentStart ... (bands - 1) {
                let worker = workers[index]
                worker.Band.SetLayerPass(0, frame.DrawRefCount, blur, false)
                worker.Start(root)
            }
            try { RasterizeBackdropPasses(frame, root, scale, width, height, dependentBands, blur) }
            finally {
                for index in independentStart ... (bands - 1) { workers[index].Wait() }
            }
            for index in independentStart ... (bands - 1) { workers[index].ThrowIfFailed() }
            if useScratch {
                let source = scratchWords!!.AsSpan(0, pixelCount)
                let destination = if let words = pixels.Words { words.AsSpan(0, pixels.Length) }
                    else { MemoryMarshal.Cast[uint8, uint32](pixels.Bytes!!.AsSpan(0, pixels.Length * 4)) }
                for y in damage.Y ... damage.Bottom {
                    let rowOffset = y * width + damage.X
                    source.Slice(rowOffset, damage.Width).CopyTo(destination.Slice(rowOffset, damage.Width))
                }
            }
        } finally {
            for index in 0 ... bands { LayerBand(index, bands).ReleaseLayerBuffers() }
            blur.Release()
            layerBuffers.EndFrame()
        }
    }

    private func LayerArenaCapacity(frame SceneFrame, work VulkanDamageRegion, bands int32) int64 {
        var depth = 0
        var maximumDepth = 0
        for index in 0 ... frame.DrawRefCount {
            let draw = frame.DrawRefs[index]
            if draw.Kind == SceneDrawKind.LayerBegin {
                if depth == layerCapacities.Length { Array.Resize(ref layerCapacities, Math.Max(4, depth * 2)) }
                if depth == maximumDepth {
                    layerCapacities[depth] = SoftwareLayerCapacity{}
                    maximumDepth++
                }
                let region = IntersectPixels(work, SoftwareRasterBand.ExtentPixels(layerRecords[draw.Index]))
                layerCapacities[depth].Width = Math.Max(layerCapacities[depth].Width, region.Width)
                layerCapacities[depth].Pixels = Math.Max(layerCapacities[depth].Pixels, int64(region.Width) * region.Height)
                depth++
            } else if draw.Kind == SceneDrawKind.LayerEnd { depth-- }
        }
        var count = 0L
        for index in 0 ... maximumDepth {
            let capacity = layerCapacities[index]
            count += Math.Min(capacity.Pixels * bands, int64(capacity.Width) * work.Height)
        }
        return count
    }

    private func BackdropBands(frame SceneFrame, work VulkanDamageRegion, bands int32,
        out first int32, out count int32) {
        first = 0
        count = bands
        if bands > 1 { PartitionLayerRows(frame, work, bands) }
        else {
            balancedBandCount = 0
            layerBandRows[0] = work.Y
            layerBandRows[1] = work.Bottom
        }
        if frame.BackdropBlurCount == 0 || bands == 1 { return }
        var top = work.Bottom
        var bottom = work.Y
        for index in 0 ... frame.BackdropBlurCount {
            let record = frame.BackdropBlur(index)
            top = Math.Min(top, int32(MathF.Floor(MathF.Min(record.OriginY, record.Bounds.Y))))
            bottom = Math.Max(bottom, int32(MathF.Ceiling(
                MathF.Max(record.OriginY + float32(record.ExtentHeight), record.Bounds.Bottom))))
        }
        let minimumHeight = Math.Max(1, work.Height / (bands * 2))
        for boundary in 1 ... bands {
            let cut = layerBandRows[boundary]
            if cut <= top || cut >= bottom { continue }
            let edge = cut - top <= bottom - cut ? top : bottom
            if edge >= layerBandRows[boundary - 1] + minimumHeight &&
                edge <= layerBandRows[boundary + 1] - minimumHeight {
                layerBandRows[boundary] = edge
            }
        }
        while first < bands - 1 && layerBandRows[first + 1] <= top { first++ }
        while count > first + 1 && layerBandRows[count - 1] >= bottom { count-- }
        count -= first
    }

    private func PartitionLayerRows(frame SceneFrame, work VulkanDamageRegion, bands int32) {
        if BalanceLayerRows(frame, work, bands) { return }
        let height = work.Height
        if layerRowWork.Length <= height { layerRowWork = [height + 1]int64 }
        Array.Clear(layerRowWork, 0, height + 1)
        for chunkIndex in 0 ... frame.ChunkCount {
            let chunk = frame.Chunks[chunkIndex]
            for ordinal in chunk.FirstDraw ... (chunk.FirstDraw + chunk.DrawCount) {
                let draw = frame.DrawRefs[ordinal]
                var bounds = chunk.Bounds
                let weight = switch draw.Kind {
                    case SceneDrawKind.Transform, SceneDrawKind.RectClipBegin, SceneDrawKind.RectClipEnd,
                        SceneDrawKind.LayerBegin, SceneDrawKind.BackdropBlur, SceneDrawKind.GeneratorEffect: 0
                    case SceneDrawKind.SolidBox: 1
                    case SceneDrawKind.LinearGradient, SceneDrawKind.RadialGradient: 6
                    case SceneDrawKind.LayerEnd: {
                        let layer = frame.Layer(draw.Index)
                        bounds = layer.Bounds
                        layer.BlendMode == 0u ? 2 : (layer.BlendMode < 12u ? 5 : 18)
                    }
                    default: 3
                }
                if weight == 0 || bounds.IsEmpty { continue }
                let top = Math.Max(work.Y, int32(MathF.Floor(bounds.Y)))
                let bottom = Math.Min(work.Bottom, int32(MathF.Ceiling(bounds.Bottom)))
                let left = Math.Max(work.X, int32(MathF.Floor(bounds.X)))
                let right = Math.Min(work.Right, int32(MathF.Ceiling(bounds.Right)))
                if top >= bottom || left >= right { continue }
                let cost = int64(right - left) * int64(weight)
                layerRowWork[top - work.Y] += cost
                layerRowWork[bottom - work.Y] -= cost
            }
        }

        var cost = int64(work.Width)
        var total = 0L
        for row in 0 ... height {
            cost += layerRowWork[row]
            total += cost
            layerRowWork[row] = total
        }
        layerBandRows[0] = work.Y
        layerBandRows[bands] = work.Bottom
        var row = 0
        for boundary in 1 ... bands {
            let target = total * int64(boundary) / bands
            let last = height - (bands - boundary)
            while row + 1 < last && layerRowWork[row] < target { row++ }
            layerBandRows[boundary] = work.Y + row + 1
            row++
        }
    }

    private func BalanceLayerRows(frame SceneFrame, work VulkanDamageRegion, bands int32) bool {
        if frame.BackdropBlurCount != 0 {
            balancedBandCount = 0
            return false
        }
        if balancedBandCount != bands || balancedDrawCount != frame.DrawRefCount
            || balancedWork.X != work.X || balancedWork.Y != work.Y
            || balancedWork.Width != work.Width || balancedWork.Height != work.Height {
            balancedBandCount = bands
            balancedDrawCount = frame.DrawRefCount
            balancedWork = work
            balanceSamples = 0
            return false
        }

        var total = 0L
        for index in 0 ... bands {
            let time = Math.Max(LayerBand(index, bands).RasterTicks, 1L)
            bandCost[index] = balanceSamples == 0 ? time : Math.Min(bandCost[index], time)
            total += bandCost[index]
        }
        balanceSamples++
        if balanceSamples < 4 { return true }
        balanceSamples = 0
        let previous = previousBandRows.AsSpan(0, bands + 1)
        layerBandRows.AsSpan(0, bands + 1).CopyTo(previous)
        var traversed = 0L
        var row = 0
        for boundary in 1 ... bands {
            let target = total * int64(boundary) / bands
            while row < bands - 1 && traversed + bandCost[row] < target {
                traversed += bandCost[row]
                row++
            }
            let length = previous[row + 1] - previous[row]
            let estimate = previous[row] + int32((target - traversed) * length / bandCost[row])
            let averaged = (estimate + previous[boundary]) / 2
            layerBandRows[boundary] = Math.Clamp(averaged, layerBandRows[boundary - 1] + 1, work.Bottom - (bands - boundary))
        }
        return true
    }

    private func RasterizeBackdropPasses(frame SceneFrame, root SoftwarePixelBuffer, scale Vector2, width int32,
        height int32, bands int32, blur SoftwareBackdropBlur) {
        var start = 0
        if frame.BackdropBlurCount != 0 {
            for index in 0 ... frame.DrawRefCount {
                let draw = frame.DrawRefs[index]
                if draw.Kind != SceneDrawKind.BackdropBlur { continue }
                RunLayerBands(root, bands, start, index, blur)
                let record = frame.BackdropBlur(draw.Index)
                let capture = blur.Prepare(record, primary.LayerExtent(), scale, layerBuffers)
                if capture.Width > 0 {
                    let source = blur.CaptureSegment().AsSpan()
                    if capture.X < 0 || capture.Y < 0 || capture.Right > width || capture.Bottom > height {
                        source.Clear()
                    }
                    let rootSpan = if let words = root.Words { words.AsSpan(0, root.Length) }
                        else { MemoryMarshal.Cast[uint8, uint32](root.Bytes!!.AsSpan(0, root.Length * 4)) }
                    for bandIndex in 0 ... bands {
                        LayerBand(bandIndex, bands).CopyBlurCapture(rootSpan, capture, source)
                    }
                    blur.Build(layerBuffers, draw.Index)
                }
                start = index
            }
        }
        RunLayerBands(root, bands, start, frame.DrawRefCount, blur)
    }

    private func LayerBand(index int32, count int32) SoftwareRasterBand ->
        index == count - 1 ? primary : workers[index].Band

    private func RunLayerBands(pixels SoftwarePixelBuffer, bands int32, start int32, end int32,
        blur SoftwareBackdropBlur) {
        for index in 0 ... bands { LayerBand(index, bands).SetLayerPass(start, end, blur) }
        RunBands(pixels, bands)
    }
}

private sealed partial class SoftwareRasterBand {
    private var layerPass bool
    private var clearLayerRoot bool
    private var layerDepth int32
    private var passStart int32
    private var passEnd int32
    private var readBackdrop bool
    private var targetLeft int32
    private var targetTop int32
    private var targetWidth int32
    private var rootDamage VulkanDamageRegion
    private var layerDither Vector2
    private var layerPixels []uint32 = Array.Empty[uint32]()
    private var layers []SoftwareLayerState = Array.Empty[SoftwareLayerState]()
    private var layerRecords []LayerRecord
    private var blur SoftwareBackdropBlur

    internal func PrepareLayers(records []LayerRecord, offset int32) int32 {
        layerPass = true
        clearLayerRoot = true
        rootDamage = damage
        layerDepth = 0
        clipDepth = 0
        layerRecords = records
        ClearSkipped()

        var depth = 0
        var maximumDepth = 0
        for index in 0 ... frame.DrawRefCount {
            let draw = frame.DrawRefs[index]
            if draw.Kind == SceneDrawKind.LayerBegin {
                if depth == layers.Length { Array.Resize(ref layers, Math.Max(4, depth * 2)) }
                if depth == maximumDepth {
                    layers[depth].Capacity = 0
                    maximumDepth++
                }
                let region = IntersectPixels(rootDamage, ExtentPixels(records[draw.Index]))
                layers[depth].Capacity = Math.Max(layers[depth].Capacity, checked(region.Width * region.Height))
                depth++
            } else if draw.Kind == SceneDrawKind.LayerEnd { depth-- }
        }
        var count = 0
        for index in 0 ... maximumDepth {
            layers[index].Offset = offset + count
            count = checked(count + layers[index].Capacity)
        }
        return count
    }

    internal func SetLayerBuffer(buffer []uint32) { layerPixels = buffer }

    internal func ReleaseLayerBuffers() { layerPixels = Array.Empty[uint32]() }

    internal func SetLayerPass(start int32, end int32, blur SoftwareBackdropBlur, readBackdrop bool = true) {
        passStart = start
        passEnd = end
        this.readBackdrop = readBackdrop
        this.blur = blur
    }

    internal func LayerExtent() VulkanDamageRegion ->
        layerDepth == 0 ? VulkanDamageRegion{Width: width, Height: height} : ExtentPixels(layers[layerDepth - 1].Record)

    internal func CopyBlurCapture(root Span[uint32], capture VulkanDamageRegion, pixels Span[uint32]) {
        let region = IntersectPixels(capture, CurrentLayerRegion())
        let source = if layerDepth == 0 { root } else {
            let layer = layers[layerDepth - 1]
            Span[uint32](layerPixels, layer.Offset, layer.Region.Width * layer.Region.Height)
        }
        for y in region.Y ... region.Bottom {
            let destination = (y - capture.Y) * capture.Width + region.X - capture.X
            source.Slice(RowOffset(y, region.X), region.Width).CopyTo(pixels.Slice(destination, region.Width))
        }
    }

    private func RasterizeLayerPass(root Span[uint32]) {
        if clearLayerRoot {
            for y in damage.Y ... damage.Bottom { root.Slice(RowOffset(y, damage.X), damage.Width).Clear() }
            clearLayerRoot = false
        }
        var pixels = if layerDepth == 0 { root } else {
            let layer = layers[layerDepth - 1]
            Span[uint32](layerPixels, layer.Offset, layer.Region.Width * layer.Region.Height)
        }
        for index in passStart ... passEnd {
            let draw = frame.DrawRefs[index]
            switch draw.Kind {
                case SceneDrawKind.LayerBegin {
                    BeginSoftwareLayer(pixels, draw.Index)
                    let layer = layers[layerDepth - 1]
                    pixels = Span[uint32](layerPixels, layer.Offset, layer.Region.Width * layer.Region.Height)
                }
                case SceneDrawKind.LayerEnd {
                    let source = layers[layerDepth - 1]
                    layerDepth--
                    clipDepth = source.ClipDepth
                    SetLayerTarget()
                    pixels = if layerDepth == 0 { root } else {
                        let layer = layers[layerDepth - 1]
                        Span[uint32](layerPixels, layer.Offset, layer.Region.Width * layer.Region.Height)
                    }
                    CompositeLayer(pixels, source, draw.ClipChainId)
                }
                case SceneDrawKind.BackdropBlur {
                    if !readBackdrop { continue }
                    if !SetupClips(draw.ClipChainId, out var visible) { skipped[int32(draw.Kind)]++ }
                    else if visible { DrawBackdropBlur(pixels) }
                }
                default { ProcessDraw(pixels, draw) }
            }
        }
    }

    private func BeginSoftwareLayer(parent Span[uint32], index int32) {
        let record = layerRecords[index]
        let region = IntersectPixels(rootDamage, ExtentPixels(record))
        let preserves = (record.Flags & uint32(LayerRecordFlags.PreservesBackdrop)) != 0u
        let target = Span[uint32](layerPixels, layers[layerDepth].Offset, region.Width * region.Height)
        if preserves {
            let copy = IntersectPixels(region, CurrentLayerRegion())
            if copy.Width != region.Width || copy.Height != region.Height { target.Clear() }
            for y in copy.Y ... copy.Bottom {
                let offset = (y - region.Y) * region.Width + copy.X - region.X
                parent.Slice(RowOffset(y, copy.X), copy.Width).CopyTo(target.Slice(offset, copy.Width))
            }
        } else { target.Clear() }

        let canonical = frame.Layers[index]
        let phase = if canonical.ReferenceIndex < 0 { Vector2(canonical.OriginX, canonical.OriginY) }
            else {
                let coverage = frame.LayerCoverage[canonical.ReferenceIndex]
                Vector2(coverage.CaptureOriginX, coverage.CaptureOriginY)
            }
        layers[layerDepth].Record = record
        layers[layerDepth].Region = region
        layers[layerDepth].Drawing = (record.Flags & uint32(LayerRecordFlags.ExpandedBackdropCapture)) != 0u
            ? IntersectPixels(region, BoundsPixels(record.Bounds, false)) : region
        layers[layerDepth].Dither = -phase
        layers[layerDepth].ClipDepth = clipDepth
        layerDepth++
        SetLayerTarget()
    }

    private func CurrentLayerRegion() VulkanDamageRegion ->
        layerDepth == 0 ? rootDamage : layers[layerDepth - 1].Region

    private func SetLayerTarget() {
        if layerDepth == 0 {
            targetLeft = 0
            targetTop = 0
            targetWidth = width
            damage = rootDamage
            layerDither = Vector2.Zero
        } else {
            let layer = layers[layerDepth - 1]
            targetLeft = layer.Region.X
            targetTop = layer.Region.Y
            targetWidth = layer.Region.Width
            damage = layer.Drawing
            layerDither = layer.Dither
        }
    }

    private func CompositeLayer(parent Span[uint32], layer SoftwareLayerState, chain int32) {
        let record = layer.Record
        if record.EffectIndex >= 0 { skipped[int32(SceneDrawKind.GeneratorEffect)]++ }
        if !SetupClips(chain, out var visible) {
            skipped[int32(SceneDrawKind.LayerEnd)]++
            return
        }
        if !visible || record.Opacity == 0.0F { return }
        let region = IntersectPixels(damage, IntersectPixels(layer.Region, BoundsPixels(record.Bounds, true)))
        let preserves = (record.Flags & uint32(LayerRecordFlags.PreservesBackdrop)) != 0u
        for y in region.Y ... region.Bottom {
            let row = parent.Slice(RowOffset(y, region.X), region.Width)
            let sourceOffset = layer.Offset + (y - layer.Region.Y) * layer.Region.Width + region.X - layer.Region.X
            let source = ReadOnlySpan[uint32](layerPixels, sourceOffset, region.Width)
            CompositeInterior(region.X, region.Right, y, out var left, out var right)
            let start = left - region.X
            let end = right - region.X
            CompositeLayerRange(row, source, 0, start, region.X, y, record, preserves, false)
            CompositeLayerRange(row, source, start, end, region.X, y, record, preserves, true)
            CompositeLayerRange(row, source, end, region.Width, region.X, y, record, preserves, false)
        }
    }

    private func CompositeLayerRange(dst Span[uint32], src ReadOnlySpan[uint32], start int32, end int32,
        x int32, y int32, record LayerRecord, preserves bool, full bool) {
        if start == end { return }
        let mode = BlendMode(int32(record.BlendMode))
        if full && !preserves {
            BlendLayerSpan(dst.Slice(start, end - start), src.Slice(start, end - start), record.Opacity, mode)
            return
        }
        if full && preserves && record.Opacity >= 1.0F {
            src.Slice(start, end - start).CopyTo(dst.Slice(start, end - start))
            return
        }
        for index in start ... end {
            let source = src[index]
            if source == 0u && !preserves { continue }
            let opacity = full ? record.Opacity : record.Opacity * CompositeCoverage(x + index, y)
            if opacity <= 0.0F { continue }
            if preserves {
                dst[index] = Encode(Vector4.Lerp(Decode(dst[index]), Decode(source), opacity))
            } else {
                BlendLayerSpan(dst.Slice(index, 1), src.Slice(index, 1), opacity, mode)
            }
        }
    }

    private func CompositeInterior(left int32, right int32, y int32, out start int32, out end int32) {
        start = left
        if pathClipCount != 0 {
            end = left
            return
        }
        end = right
        let sy = float32(y) + 0.5F
        for index in 0 ... clipCount {
            clipBoxes[index].Interior(sy, out var clipStart, out var clipEnd)
            start = Math.Max(start, clipStart)
            end = Math.Min(end, clipEnd)
        }
        start = Math.Min(start, right)
        end = Math.Max(start, end)
    }

    private func CompositeCoverage(x int32, y int32) float32 {
        var coverage = pathClipCount == 0 ? 1.0F : PathClipCoverage(x, y)
        for index in 0 ... clipCount { coverage *= clipBoxes[index].Coverage(float32(x) + 0.5F, float32(y) + 0.5F) }
        return coverage
    }

    shared {
        internal func ExtentPixels(record LayerRecord) VulkanDamageRegion -> VulkanDamageRegion{
            X: int32(record.OriginX), Y: int32(record.OriginY),
            Width: int32(record.ExtentWidth), Height: int32(record.ExtentHeight),
        }

        internal func BoundsPixels(bounds ConservativeBounds, centers bool) VulkanDamageRegion {
            let left = centers ? CeilPixel(bounds.X) : int32(MathF.Floor(bounds.X))
            let top = centers ? CeilPixel(bounds.Y) : int32(MathF.Floor(bounds.Y))
            let right = centers ? CeilPixel(bounds.Right) : int32(MathF.Ceiling(bounds.Right))
            let bottom = centers ? CeilPixel(bounds.Bottom) : int32(MathF.Ceiling(bounds.Bottom))
            return VulkanDamageRegion{X: left, Y: top, Width: right - left, Height: bottom - top}
        }
    }
}
