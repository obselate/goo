package Goo

import System.Collections.Generic

internal partial class VulkanSceneCompiler {
    internal var TrackSoftwareEditorDamage bool

    private func UpdateSoftwareEditorDamage(slot int32, node Node, firstChunk int32, endChunk int32,
        staticKey uint64, visible ConservativeBounds, activeClip ConservativeBounds) ConservativeBounds? {
        let state = paintCache.GetOrCreateEditorDamageState(slot)
        let old = state.Previous
        let current = state.Current
        current.Clear()
        let clip = IntersectBounds(activeClip, visible)
        var valid = state.Stamp + 1uL == compileStamp && state.MountGeneration == node.MountGeneration
            && state.StaticKey == staticKey && ExactBounds(state.Clip, clip)
            && state.ScrollX == node.PlacedScrollX && state.ScrollY == node.PlacedScrollY
        var clipKey = PathHashOffset
        for chunkIndex in firstChunk ... endChunk {
            let chunk = frame.Chunks[chunkIndex]
            for index in chunk.FirstDraw ... chunk.FirstDraw + chunk.DrawCount {
                let draw = frame.DrawRefs[index]
                if draw.ClipChainId != 0 {
                    state.Stamp = 0uL
                    return nil
                }
                var bounds ConservativeBounds
                var transform int32
                switch draw.Kind {
                    case SceneDrawKind.Transform, SceneDrawKind.RectClipBegin, SceneDrawKind.RectClipEnd {
                        clipKey = MixHashValue(clipKey, frame.DrawContentDigest(draw))
                        continue
                    }
                    case SceneDrawKind.SolidBox {
                        let box = frame.SolidBoxes[draw.Index]
                        bounds = box.Bounds
                        transform = box.TransformIndex
                    }
                    case SceneDrawKind.CachedTextSegment {
                        let text = frame.CachedTextSegments[draw.Index]
                        bounds = text.Bounds
                        transform = text.TransformIndex
                    }
                    default {
                        state.Stamp = 0uL
                        return nil
                    }
                }
                let world = ResolveCompilerFrameTransform(transform, true)
                let painted = IntersectBounds(TransformCompilerBounds(bounds, world).Inflate(2.0F), clip)
                current.Add(SoftwareEditorDraw{Bounds: painted, Key: frame.DrawContentDigest(draw)})
            }
        }
        valid = valid && state.ClipKey == clipKey
        state.ClipKey = clipKey
        state.Clip = clip
        state.Stamp = compileStamp
        state.MountGeneration = node.MountGeneration
        state.StaticKey = staticKey
        state.ScrollX = node.PlacedScrollX
        state.ScrollY = node.PlacedScrollY
        state.Previous = current
        state.Current = old
        if !valid { return nil }

        var start = 0
        while start < old.Count && start < current.Count && SameEditorDraw(old[start], current[start]) { start++ }
        var oldEnd = old.Count
        var newEnd = current.Count
        while oldEnd > start && newEnd > start && SameEditorDraw(old[oldEnd - 1], current[newEnd - 1]) {
            oldEnd--
            newEnd--
        }
        var total = ConservativeBounds{}
        for index in start ... oldEnd { AccumulateEditorDrawBounds(ref total, old[index].Bounds) }
        for index in start ... newEnd { AccumulateEditorDrawBounds(ref total, current[index].Bounds) }
        return total
    }

    private func AccumulateEditorDrawBounds(ref total ConservativeBounds, bounds ConservativeBounds) {
        if !bounds.IsEmpty { total = total.IsEmpty ? bounds : unionVulkanSceneBounds(total, bounds) }
    }

    private func SameEditorDraw(left SoftwareEditorDraw, right SoftwareEditorDraw) bool ->
        left.Key == right.Key && ExactBounds(left.Bounds, right.Bounds)
}

internal struct SoftwareEditorDraw {
    internal var Key uint64
    internal var Bounds ConservativeBounds
}

internal sealed class SoftwareEditorDamageState {
    internal var Stamp uint64
    internal var MountGeneration uint64
    internal var StaticKey uint64
    internal var ClipKey uint64
    internal var Clip ConservativeBounds
    internal var ScrollX float32
    internal var ScrollY float32
    internal var Previous List[SoftwareEditorDraw] = List[SoftwareEditorDraw]()
    internal var Current List[SoftwareEditorDraw] = List[SoftwareEditorDraw]()
}
