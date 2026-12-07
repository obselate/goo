package Goo

import System
import System.Collections.Generic
import System.Numerics

internal struct SoftwareScrollCopy {
    internal var Region VulkanDamageRegion
    internal var Offset int32
}

internal partial class VulkanSceneCompiler {
    private var previousSoftwareScroll SoftwareScrollSnapshot?
    private var nextSoftwareScroll SoftwareScrollSnapshot?
    private var softwareScrollFractional bool

    internal func ClearSoftwareScroll() {
        if let snapshot = previousSoftwareScroll { snapshot.Valid = false }
    }

    /// A single integer rectangular viewport can translate only the ordered draw sequence
    /// common to both frames. Fixed overlays and independently transformed content are excluded.
    internal func UpdateSoftwareScroll(allowCopy bool, out copy SoftwareScrollCopy) bool {
        copy = SoftwareScrollCopy{}
        let current = nextSoftwareScroll ?? SoftwareScrollSnapshot()
        let previous = previousSoftwareScroll
        previousSoftwareScroll = current
        nextSoftwareScroll = previous
        current.Valid = ReadSoftwareScroll(current)
        if !allowCopy || !current.Valid || previous == nil || !previous.Valid || current.Owner != previous.Owner
            || !ExactBounds(current.Clip, previous.Clip) || current.Fixed.Count != previous.Fixed.Count { return false }
        for index in 0 ... current.Fixed.Count {
            if !SameSoftwareScrollDraw(current.Fixed[index], previous.Fixed[index]) { return false }
        }
        let offset = current.Offset - previous.Offset
        if offset == 0 || Math.Abs(offset) >= int32(current.Clip.Height) { return false }
        let overlapTop = current.Clip.Y + Math.Max(current.Offset, previous.Offset)
        let overlapBottom = current.Clip.Bottom + Math.Min(current.Offset, previous.Offset)
        var left = 0
        var right = 0
        while true {
            left = NextOverlappingScrollDraw(previous.Moving, left, overlapTop, overlapBottom)
            right = NextOverlappingScrollDraw(current.Moving, right, overlapTop, overlapBottom)
            if left == previous.Moving.Count || right == current.Moving.Count {
                if left != previous.Moving.Count || right != current.Moving.Count { return false }
                break
            }
            let before = previous.Moving[left++]
            let after = current.Moving[right++]
            if !SameSoftwareScrollDraw(before, after) { return false }
        }
        copy = SoftwareScrollCopy{Region: VulkanDamageRegion{X: int32(current.Clip.X), Y: int32(current.Clip.Y),
            Width: int32(current.Clip.Width), Height: int32(current.Clip.Height)}, Offset: offset}
        return true
    }

    private func ReadSoftwareScroll(result SoftwareScrollSnapshot) bool {
        if softwareScrollFractional || frame.TransformCount != 1 || frame.LayerCount != 0 || frame.BackdropBlurCount != 0 {
            return false
        }
        let scroll = frame.Transforms[0]
        if scroll.Kind != SceneTransformKind.ScrollPlacement || scroll.ParentIndex != -1 || scroll.TX != 0.0F
            || scroll.TY < 0.0F || scroll.TY >= 8388608.0F || scroll.TY != scroll.ScrollPixelY { return false }
        result.Owner = scroll.ScrollOwnerId
        result.Offset = int32(scroll.TY)
        result.Fixed.Clear()
        result.Moving.Clear()
        var clip = ConservativeBounds{}
        var clipStage = 0
        for index in 0 ... frame.DrawRefCount {
            let draw = frame.DrawRefs[index]
            if draw.ClipChainId != 0 || draw.Flags != 0u { return false }
            var valueKey = SoftwareScrollDraw{Kind: draw.Kind}
            var transform int32
            switch draw.Kind {
                case SceneDrawKind.Transform { continue }
                case SceneDrawKind.RectClipBegin {
                    if clipStage != 0 { return false }
                    let rect = frame.RectClips[draw.Index]
                    clip = rect.Bounds
                    if rect.TransformIndex != -1 || rect.ParentIndex != -1 || clip.IsEmpty || !IntegralSoftwareBounds(clip)
                        || !ExactBounds(IntersectBounds(clip, frame.ViewportBounds), clip) { return false }
                    for stationary in result.Fixed {
                        if !IntersectBounds(stationary.Bounds, clip).IsEmpty
                            && !ExactBounds(IntersectBounds(stationary.Bounds, clip), clip) { return false }
                    }
                    clipStage = 1
                    continue
                }
                case SceneDrawKind.RectClipEnd {
                    if clipStage != 1 { return false }
                    clipStage = 2
                    continue
                }
                case SceneDrawKind.SolidBox {
                    let value = frame.SolidBoxes[draw.Index]
                    valueKey.Bounds = value.Bounds
                    valueKey.Opacity = value.Opacity
                    valueKey.Paint = value.Color
                    valueKey.Aux = value.SnapToPixels ? 1uL : 0uL
                    transform = value.TransformIndex
                }
                case SceneDrawKind.RoundedBox {
                    if clipStage != 1 { return false }
                    let value = frame.RoundedBoxes[draw.Index]
                    valueKey.Bounds = value.Bounds
                    valueKey.Opacity = value.Opacity
                    valueKey.Paint = value.Color
                    valueKey.Geometry = Vector4(value.RadiusTopLeft, value.RadiusTopRight,
                        value.RadiusBottomRight, value.RadiusBottomLeft)
                    valueKey.Border = Vector2(value.OpaqueBorderWidth, value.OpaqueBorderHeight)
                    transform = value.TransformIndex
                }
                case SceneDrawKind.CachedImage {
                    if clipStage != 1 { return false }
                    let value = frame.CachedImages[draw.Index]
                    valueKey.Bounds = value.Bounds
                    valueKey.Opacity = value.Opacity
                    valueKey.Paint = value.Sampling
                    valueKey.Geometry = Vector4(value.SourceX, value.SourceY, value.SourceWidth, value.SourceHeight)
                    valueKey.Id = value.ImageId.LogicalId
                    valueKey.Aux = value.ImageId.Version
                    transform = value.TransformIndex
                }
                case SceneDrawKind.CachedTextSegment {
                    if clipStage != 1 { return false }
                    let value = frame.CachedTextSegments[draw.Index]
                    let segment = value.Segment
                    if segment == nil || segment.ClipChainId != 0 || segment.EffectMode != 0u { return false }
                    valueKey.Bounds = value.Bounds
                    valueKey.Id = value.SegmentId
                    valueKey.Aux = value.SegmentVersion
                    valueKey.Paint = uint32(value.GlyphCount)
                    transform = value.TransformIndex
                }
                default { return false }
            }
            if draw.Kind != SceneDrawKind.CachedTextSegment && !IntegralSoftwareBounds(valueKey.Bounds) { return false }
            if clipStage == 0 && transform == -1 {
                result.Fixed.Add(valueKey)
            } else if clipStage == 1 && transform == 0 {
                result.Moving.Add(valueKey)
            } else { return false }
        }
        result.Clip = clip
        return clipStage == 2
    }

    private func IntegralSoftwareBounds(bounds ConservativeBounds) bool ->
        bounds.X == MathF.Truncate(bounds.X) && bounds.Y == MathF.Truncate(bounds.Y)
        && bounds.Width == MathF.Truncate(bounds.Width) && bounds.Height == MathF.Truncate(bounds.Height)

    private func NextOverlappingScrollDraw(draws List[SoftwareScrollDraw], index int32, top float32, bottom float32) int32 {
        var cursor = index
        while cursor < draws.Count {
            let bounds = draws[cursor].Bounds
            if bounds.Bottom + 2.0F > top && bounds.Y - 2.0F < bottom { break }
            cursor++
        }
        return cursor
    }

    private func SameSoftwareScrollDraw(left SoftwareScrollDraw, right SoftwareScrollDraw) bool ->
        left.Kind == right.Kind && left.Id == right.Id && left.Aux == right.Aux && left.Paint == right.Paint
        && left.Opacity == right.Opacity && left.Geometry == right.Geometry && left.Border == right.Border
        && ExactBounds(left.Bounds, right.Bounds)
}

internal struct SoftwareScrollDraw {
    internal var Kind SceneDrawKind
    internal var Id uint64
    internal var Aux uint64
    internal var Paint uint32
    internal var Opacity float32
    internal var Geometry Vector4
    internal var Border Vector2
    internal var Bounds ConservativeBounds
}

internal sealed class SoftwareScrollSnapshot {
    internal var Valid bool
    internal var Owner uint64
    internal var Offset int32
    internal var Clip ConservativeBounds
    internal let Fixed List[SoftwareScrollDraw] = List[SoftwareScrollDraw]()
    internal let Moving List[SoftwareScrollDraw] = List[SoftwareScrollDraw]()
}
