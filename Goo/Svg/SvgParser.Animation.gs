package Goo

import System
import System.Collections.Generic
import System.Globalization
import System.Linq
import System.Xml
import System.Xml.Linq

internal partial class SvgParser {
    private func ParseAnimation(element XElement, node ParsedSvgNode, viewport SvgViewport, fontSize float64) {
        let name = LocalName(element)
        let isTransform = name == "animateTransform"
        let attributeName = (string?(element.Attribute("attributeName")) ?? (isTransform ? "transform" : "")).Trim().ToLowerInvariant()
        if isTransform && attributeName != "transform" { throw Fail(element, "animateTransform must target transform") }
        if !isTransform && attributeName.Length == 0 { throw Fail(element, "animate requires attributeName") }
        if attributeName == "transform" && !isTransform { throw Fail(element, "transform animation requires animateTransform") }

        if isTransform {
            let type = (string?(element.Attribute("type")) ?? "").Trim().ToLowerInvariant()
            if type is not("matrix" or "translate" or "scale" or "rotate" or "skewx" or "skewy") {
                throw Fail(element, "animateTransform type is not supported")
            }
            if node.TransformTrack != VectorAnimationFlags.MissingIndex {
                throw Fail(element, "a node cannot have multiple transform animations")
            }
            node.TransformTrack = BuildTrack(element, VectorAnimationKind.Transform, type, nil, nil, 1.0, viewport, fontSize)
            return
        }
        if attributeName is "d" or "path" {
            if !node.IsPath || node.PathData == nil {
                throw Fail(element, "path morph animation requires a path shape")
            }
            if node.MorphTrack != VectorAnimationFlags.MissingIndex {
                throw Fail(element, "a node cannot have multiple path morph animations")
            }
            node.MorphTrack = BuildTrack(element, VectorAnimationKind.Morph, attributeName, node.Stroke, node.PathData, 1.0, viewport, fontSize)
            return
        }
        let kind = switch attributeName {
            case "opacity": VectorAnimationKind.Opacity
            case "fill" or "stroke": VectorAnimationKind.Color
            case "stroke-width" or "stroke-miterlimit" or "stroke-linecap" or "stroke-linejoin" or "stroke-dashoffset":
                VectorAnimationKind.Stroke
            case "fill-opacity" or "stroke-opacity" or "stroke-dasharray":
                throw Fail(element, "$attributeName animation is not supported")
            default: throw Fail(element, "attribute '$attributeName' is not in the controlled animation subset")
        }
        if kind == VectorAnimationKind.Opacity {
            if node.OpacityTrack != VectorAnimationFlags.MissingIndex {
                throw Fail(element, "a node cannot have multiple opacity animations")
            }
            node.OpacityTrack = BuildTrack(element, kind, attributeName, nil, nil, 1.0, viewport, fontSize)
            return
        }
        if node.PathData == nil { throw Fail(element, "attribute '$attributeName' requires a shape node") }
        if kind == VectorAnimationKind.Color {
            let isFill = attributeName == "fill"
            let paint = (isFill ? node.Fill : node.Stroke?.Paint)
                ?? throw Fail(element, "attribute '$attributeName' has no static paint to animate")
            if paint.Gradient != nil || paint.IsCurrentColor {
                throw Fail(element, "attribute '$attributeName' animation requires a solid paint")
            }
            if (isFill ? node.FillTrack : node.StrokeColorTrack) != VectorAnimationFlags.MissingIndex {
                throw Fail(element, "a paint cannot have multiple color animations")
            }
            let paintOpacity = isFill ? node.FillOpacity : node.StrokeOpacity
            let track = BuildTrack(element, kind, attributeName, node.Stroke, nil, paintOpacity, viewport, fontSize)
            if isFill { node.FillTrack = track } else { node.StrokeColorTrack = track }
            return
        }
        let stroke = node.Stroke ?? throw Fail(element, "attribute '$attributeName' requires a stroke")
        if node.StrokePropTrack != VectorAnimationFlags.MissingIndex {
            throw Fail(element, "a stroke cannot have multiple property animations")
        }
        node.StrokePropTrack = BuildTrack(element, kind, attributeName, stroke, nil, 1.0, viewport, fontSize)
    }

    private func BuildTrack(
        element XElement, kind VectorAnimationKind, attribute string,
        baseStroke VectorStroke?, basePath SvgPathData?, paintOpacity float64,
        viewport SvgViewport, fontSize float64
    ) uint32 {
        ValidateAnimationPolicy(element)
        let duration = ParseDuration(string?(element.Attribute("dur")) ?? "", element)
        let (repeatIndefinite, repeatCount) = ReadRepeatCount(element)
        if reservedAnimationTracks >= MaxAnimationTracks {
            throw Fail(element, "animation track limit exceeded")
        }
        let rawValues = ReadAnimationValues(element, (MaxAnimationKeyframes - reservedAnimationKeyframes) / repeatCount)
        if rawValues.Count < 2 { throw Fail(element, "animation requires at least two values") }
        let expandedCount = checked(int64(rawValues.Count) * int64(repeatCount))
        if reservedAnimationTracks >= MaxAnimationTracks
            || expandedCount > int64(MaxAnimationKeyframes - reservedAnimationKeyframes) {
            throw Fail(element, "animation track limit exceeded")
        }
        reservedAnimationTracks++
        reservedAnimationKeyframes += checked(int32(expandedCount))
        if kind == VectorAnimationKind.Morph && basePath != nil {
            let expandedCurves = checked(int64(basePath.CurveCount) * expandedCount)
            if expandedCurves > int64(MaxMorphCurves) - reservedMorphCurves {
                throw Fail(element, "morph curve limit exceeded")
            }
            reservedMorphCurves += expandedCurves
        }
        let times = ReadKeyTimes(element, rawValues.Count)
        let calcMode = (string?(element.Attribute("calcMode")) ?? "linear").Trim().ToLowerInvariant()
        if calcMode is not("linear" or "discrete" or "spline") {
            throw Fail(element, "calcMode '$calcMode' is not supported")
        }
        let splines = ReadKeySplines(element, calcMode, rawValues.Count)
        let baseKeyframes = [rawValues.Count]VectorAnimationKeyframe
        for i in 0 ... rawValues.Count {
            let easing = switch calcMode {
                case "discrete" when i < rawValues.Count - 1: VectorEasingKind.Step
                case "spline" when i < rawValues.Count - 1: VectorEasingKind.Cubic
                default: VectorEasingKind.Linear
            }
            let spline = i < splines.Count ? splines[i] : (0.0, 0.0, 0.0, 0.0)
            baseKeyframes[i] = ParseAnimationKeyframe(
                rawValues[i], times[i] * duration, easing, spline,
                kind, attribute, element, baseStroke, basePath, paintOpacity, viewport, fontSize
            )
        }
        let keyframeStart = animationKeyframes.Count
        if repeatIndefinite {
            for i in 0 ... baseKeyframes.Length { animationKeyframes.Add(baseKeyframes[i]) }
            let idx = animationTracks.Count
            animationTracks.Add(VectorAnimationTrack(kind, uint32(keyframeStart), uint32(baseKeyframes.Length),
                F32(duration), VectorAnimationFlags.Loop))
            return uint32(idx)
        }
        for cycle in 0 ... repeatCount {
            let offset = F32(float64(cycle) * duration)
            for i in 0 ... baseKeyframes.Length {
                let kf = baseKeyframes[i]
                animationKeyframes.Add(VectorAnimationKeyframe(
                    kf.Time + offset, kf.A, kf.B, kf.C, kf.D, kf.E, kf.F,
                    kf.Easing, kf.ControlA, kf.ControlB, kf.ControlC, kf.ControlD,
                    kf.TargetCurveStart, kf.TargetCurveCount
                ))
            }
        }
        let idx = animationTracks.Count
        animationTracks.Add(VectorAnimationTrack(kind, uint32(keyframeStart),
            uint32(baseKeyframes.Length * repeatCount), F32(duration * float64(repeatCount)), 0u))
        return uint32(idx)
    }

    private func ParseAnimationKeyframe(
        raw string, time float64, easing VectorEasingKind, spline (float64, float64, float64, float64),
        kind VectorAnimationKind, attribute string, owner XElement,
        baseStroke VectorStroke?, basePath SvgPathData?, paintOpacity float64,
        viewport SvgViewport, fontSize float64
    ) VectorAnimationKeyframe {
        var a = 0.0F
        var b = 0.0F
        var c = 0.0F
        var d = 0.0F
        var e = 0.0F
        var f = 0.0F
        var curveStart = VectorAnimationFlags.MissingIndex
        var curveCount = 0u
        switch kind {
            case VectorAnimationKind.Transform {
                let values = ParseNumberList(raw, owner, "animateTransform value")
                let m = BuildTransformMatrix(attribute, values, owner)
                a = F32(m.A)
                b = F32(m.C)
                c = F32(m.B)
                d = F32(m.D)
                e = F32(m.E)
                f = F32(m.F)
            }
            case VectorAnimationKind.Opacity {
                a = F32(ParseOpacity(raw, owner, "opacity"))
            }
            case VectorAnimationKind.Color {
                let color = ParseColor(raw, owner)
                a = color.R
                b = color.G
                c = color.B
                d = F32(float64(color.A) * paintOpacity)
            }
            case VectorAnimationKind.Stroke {
                let stroke = baseStroke ?? throw Fail(owner, "stroke animation has no base stroke")
                var width = stroke.Width
                var miter = stroke.MiterLimit
                var cap = stroke.Cap
                var join = stroke.Join
                var dashOffset = stroke.Dashes?.Offset ?? 0.0
                switch attribute {
                    case "stroke-width" {
                        width = ParseLength(raw, viewport.Diagonal, fontSize, owner, attribute)
                        if width < 0.0 { throw Fail(owner, "stroke-width cannot be negative") }
                    }
                    case "stroke-miterlimit" {
                        miter = ParseLooseNumber(raw, owner, attribute)
                        if miter < 1.0 { throw Fail(owner, "stroke-miterlimit must be at least one") }
                    }
                    case "stroke-linecap" { cap = ParseCap(raw, owner) }
                    case "stroke-linejoin" { join = ParseJoin(raw, owner) }
                    case "stroke-dashoffset" { dashOffset = ParseLength(raw, viewport.Diagonal, fontSize, owner, attribute) }
                    default { throw Fail(owner, "stroke property '$attribute' is not supported") }
                }
                a = F32(width)
                b = F32(miter)
                c = float32(int32(cap))
                d = float32(int32(join))
                e = F32(dashOffset)
            }
            case VectorAnimationKind.Morph {
                let sourcePath = basePath ?? throw Fail(owner, "path morph animation has no base path")
                let target = SvgPathParser.Parse(raw, cast[IXmlLineInfo](owner))
                ValidateMorphTopology(sourcePath, target, owner)
                if target.CurveCount == 0 || target.CurveCount > MaxMorphCurves - morphCurves.Count {
                    throw Fail(owner, "morph curve limit exceeded")
                }
                curveStart = uint32(morphCurves.Count)
                curveCount = uint32(target.CurveCount)
                for i in 0 ... target.Quadratics.Count {
                    let q = target.Quadratics[i]
                    morphCurves.Add(VectorAnimationCurve(q.X0, q.Y0, q.CX, q.CY, q.X1, q.Y1))
                }
            }
        }
        return VectorAnimationKeyframe(
            F32(time), a, b, c, d, e, f, easing,
            F32(spline.Item1), F32(spline.Item2), F32(spline.Item3), F32(spline.Item4),
            curveStart, curveCount
        )
    }

    shared {
        private func IsAnimationElement(element XElement) bool -> LocalName(element) is "animate" or "animateTransform"

        private func ValidateAnimationPolicy(element XElement) {
            if let begin = string?(element.Attribute("begin")) && begin.Trim() is not("0" or "0s" or "0ms") {
                throw Fail(element, "event-driven or delayed animation begin values are not supported")
            }
            let attributeType = (string?(element.Attribute("attributeType")) ?? "auto").Trim().ToLowerInvariant()
            if attributeType is not("auto" or "xml") { throw Fail(element, "CSS animation attributeType is not supported") }
            if (string?(element.Attribute("additive")) ?? "replace").Trim().ToLowerInvariant() != "replace" {
                throw Fail(element, "additive animation is not supported")
            }
            if (string?(element.Attribute("accumulate")) ?? "none").Trim().ToLowerInvariant() != "none" {
                throw Fail(element, "accumulate animation is not supported")
            }
            if (string?(element.Attribute("restart")) ?? "always").Trim().ToLowerInvariant() != "always" {
                throw Fail(element, "restart animation values other than always are not supported")
            }
            if (string?(element.Attribute("fill")) ?? "remove").Trim().ToLowerInvariant() != "freeze" {
                throw Fail(element, "animation requires fill='freeze'")
            }
            if element.Attribute("end") != nil || element.Attribute("repeatDur") != nil
                || element.Attribute("min") != nil || element.Attribute("max") != nil {
                throw Fail(element, "event-driven or duration-bounded SMIL timing is not supported")
            }
        }

        private func ReadAnimationValues(element XElement, limit int32) List[string] {
            if let values = string?(element.Attribute("values")) {
                if element.Attribute("from") != nil || element.Attribute("to") != nil || element.Attribute("by") != nil {
                    throw Fail(element, "values cannot be combined with from, to, or by")
                }
                let result = List[string]()
                let span = values.AsSpan()
                var start = 0
                while start < span.Length {
                    let next = span.Slice(start).IndexOf(';')
                    let end = next < 0 ? span.Length : start + next
                    let item = span.Slice(start, end - start).Trim()
                    start = end + 1
                    if item.Length == 0 { continue }
                    if result.Count >= limit { throw Fail(element, "animation track limit exceeded") }
                    result.Add(item.ToString())
                }
                return result
            }
            let from = string?(element.Attribute("from"))
            let to = string?(element.Attribute("to"))
            if from != nil && to != nil && element.Attribute("by") == nil {
                return List[string]{ from.Trim(), to.Trim() }
            }
            throw Fail(element, "controlled animation requires values or both from and to")
        }

        private func ReadKeyTimes(element XElement, count int32) List[float64] {
            guard let raw = string?(element.Attribute("keyTimes")) else {
                let result = List[float64](count)
                for index in 0 ... count { result.Add(float64(index) / float64(count - 1)) }
                return result
            }
            let values = raw.Split(';', StringSplitOptions.TrimEntries)
                .Where((value string) -> value.Length != 0)
                .Select((value string) -> ParseLooseNumber(value, element, "keyTimes")).ToList()
            if values.Count != count || values.Count < 2 || values[0] != 0.0 || values[values.Count - 1] != 1.0 {
                throw Fail(element, "keyTimes must match values and span zero to one")
            }
            for index in 1 ... values.Count {
                if values[index] < values[index - 1] || values[index] < 0.0 || values[index] > 1.0 {
                    throw Fail(element, "keyTimes must be ordered values between zero and one")
                }
            }
            return values
        }

        private func ReadKeySplines(element XElement, calcMode string, valueCount int32) List[(float64, float64, float64, float64)] {
            let raw = string?(element.Attribute("keySplines"))
            if calcMode == "spline" && raw == nil { throw Fail(element, "calcMode='spline' requires keySplines") }
            if raw == nil { return List[(float64, float64, float64, float64)]() }
            if calcMode != "spline" { throw Fail(element, "keySplines requires calcMode='spline'") }
            let result = List[(float64, float64, float64, float64)]()
            for part in raw.Split(';', StringSplitOptions.TrimEntries) {
                let values = ParseNumberList(part, element, "keySplines")
                if values.Count != 4 || values.Any((v float64) -> v < 0.0 || v > 1.0) {
                    throw Fail(element, "each keySpline requires four values between zero and one")
                }
                result.Add((values[0], values[1], values[2], values[3]))
            }
            if result.Count != valueCount - 1 {
                throw Fail(element, "keySplines must contain one cubic for each keyframe segment")
            }
            return result
        }

        private func ReadRepeatCount(element XElement) (bool, int32) {
            let raw = (string?(element.Attribute("repeatCount")) ?? "1").Trim().ToLowerInvariant()
            if raw == "indefinite" { return (true, 1) }
            if !float64.TryParse(raw, NumberStyles.Float, CultureInfo.InvariantCulture, out var value)
                || !Double.IsFinite(value) || value < 1.0 || value > 64.0 || Math.Truncate(value) != value {
                throw Fail(element, "repeatCount must be indefinite or an integer from one to 64")
            }
            return (false, int32(value))
        }

        private func ParseDuration(value string, owner XElement) float64 {
            let text = value.Trim().ToLowerInvariant()
            if text.Length == 0 || text == "indefinite" {
                throw Fail(owner, "animation dur must be a finite positive time")
            }
            let isMs = text.EndsWith("ms", StringComparison.Ordinal)
            let numberText = isMs ? text[.. ^2] : (text.EndsWith('s') ? text[.. ^1] : text)
            if !float64.TryParse(numberText, NumberStyles.Float, CultureInfo.InvariantCulture, out var result)
                || !Double.IsFinite(result) || result <= 0.0 {
                throw Fail(owner, "animation dur must be a finite positive time")
            }
            return result * (isMs ? 0.001 : 1.0)
        }

        private func ValidateMorphTopology(basePath SvgPathData, target SvgPathData, owner XElement) {
            if basePath.Contours.Count != target.Contours.Count {
                throw Fail(owner, "path morph target contour count does not match the base path")
            }
            for i in 0 ... basePath.Contours.Count {
                let bc = basePath.Contours[i]
                let tc = target.Contours[i]
                if bc.Closed != tc.Closed {
                    throw Fail(owner, "path morph target contour $i closed state does not match the base path")
                }
                if (bc.End - bc.Start) != (tc.End - tc.Start) {
                    throw Fail(owner, "path morph target contour $i curve count does not match the base path")
                }
                ValidateContourConnectivity(basePath.Quadratics, bc, owner, i)
                ValidateContourConnectivity(target.Quadratics, tc, owner, i)
            }
        }

        private func ValidateContourConnectivity(quadratics List[PathQuadratic], contour PathContour, owner XElement, contourIndex int32) {
            if contour.End <= contour.Start {
                throw Fail(owner, "path morph target contour $contourIndex has no curves")
            }
            for i in contour.Start + 1 ... contour.End {
                let prev = quadratics[i - 1]
                let cur = quadratics[i]
                if cur.X0 != prev.X1 || cur.Y0 != prev.Y1 {
                    throw Fail(owner, "path morph target contour $contourIndex has disconnected curves")
                }
            }
            if contour.Closed {
                let first = quadratics[contour.Start]
                let last = quadratics[contour.End - 1]
                if last.X1 != first.X0 || last.Y1 != first.Y0 {
                    throw Fail(owner, "path morph target contour $contourIndex closed endpoint does not match")
                }
            }
        }
    }
}
