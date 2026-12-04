package Goo

import System
import System.Collections.Generic
import System.Globalization
import System.Linq
import System.Xml
import System.Xml.Linq

internal partial class SvgParser {
    private func BuildShape(element XElement, node ParsedSvgNode, path SvgPathData, style SvgStyle, viewport SvgViewport) {
        ReserveCurves(path)
        let bounds = path.Bounds()
        node.PathData = path
        node.IsPath = LocalName(element) == "path"
        node.FillRule = style.FillRule
        node.FillOpacity = style.FillOpacity
        node.Fill = ParsePaint(style.Fill, style.FillOpacity, bounds, element)
        if let rawStroke = style.Stroke && !IsNone(rawStroke) {
            let paint = ParsePaint(rawStroke, style.StrokeOpacity, bounds, element)
                ?? throw Fail(element, "stroke paint is empty")
            if paint.Gradient != nil { throw Fail(element, "gradient stroke paints are not supported") }
            var dashes DashPattern? = nil
            if let values = style.Dashes {
                ReserveDashes(values.Length, element)
                dashes = DashPattern(values, style.DashOffset)
            }
            node.StrokeOpacity = style.StrokeOpacity
            node.Stroke = VectorStroke(style.StrokeWidth, paint){
                .Cap: style.StrokeCap,
                .Join: style.StrokeJoin,
                .MiterLimit: style.MiterLimit,
                .Dashes: dashes,
                .VectorEffect: style.VectorEffect,
            }
        }
    }

    private func ApplyClip(node ParsedSvgNode, value string, owner XElement, viewport SvgViewport, fontSize float64) {
        let (clipPath, clipRule) = ParseClip(value, owner, viewport, fontSize, node)
        if !clipPath.IsEmpty {
            node.ClipPath = clipPath
            node.ClipRule = clipRule
        }
    }

    private func ParseClip(
        value string, owner XElement, viewport SvgViewport, fontSize float64, targetNode ParsedSvgNode
    ) (SvgPathData, FillRule) {
        let id = ParseLocalUrl(value, owner, "clip-path")
        if !clips.TryGetValue(id, out var element) {
            throw Fail(owner, "clipPath '#$id' was not found")
        }
        let units = string?(element.Attribute("clipPathUnits")) ?? "userSpaceOnUse"
        if units is not("userSpaceOnUse" or "objectBoundingBox") {
            throw Fail(element, "clipPathUnits='$units' is not supported")
        }
        let isObb = units == "objectBoundingBox"
        var clipViewport = isObb ? SvgViewport(0.0, 0.0, 1.0, 1.0) : viewport
        var clipTransform = ParseTransform(string?(element.Attribute("transform")), element)
        if isObb {
            let bounds = targetNode.ComputeBounds()
            let bw = bounds.MaxX - bounds.MinX
            let bh = bounds.MaxY - bounds.MinY
            if !bounds.Valid || bw <= 0.0 || bh <= 0.0 {
                return (SvgPathData(), FillRule.NonZero)
            }
            clipTransform = SvgMatrix(bw, 0.0, 0.0, bh, bounds.MinX, bounds.MinY) * clipTransform
        }
        let clipStyle = ResolveStyle(element, SvgStyle(), clipViewport)
        let clip = SvgPathData()
        var clipRule = FillRule.NonZero
        var foundRule = false
        CollectClipChildren(element, clipStyle, clipTransform, clipViewport, fontSize, clip, ref clipRule, ref foundRule, 0)
        if clip.IsEmpty { throw Fail(element, "clipPath has no representable geometry") }
        return (clip, clipRule)
    }

    private func CollectClipChildren(
        parent XElement, parentStyle SvgStyle, parentTransform SvgMatrix, viewport SvgViewport,
        fontSize float64, clip SvgPathData, ref clipRule FillRule, ref foundRule bool, depth int32
    ) {
        if depth >= MaxRenderDepth { throw Fail(parent, "clipPath depth exceeds limit") }
        for child in parent.Elements() {
            let name = LocalName(child)
            if name is "title" or "desc" or "metadata" { continue }
            if name == "g" {
                let groupStyle = ResolveStyle(child, parentStyle, viewport)
                let nested = parentTransform * ParseTransform(string?(child.Attribute("transform")), child)
                CollectClipChildren(child, groupStyle, nested, viewport, fontSize, clip, ref clipRule, ref foundRule, depth + 1)
                continue
            }
            if name == "use" {
                guard let href = GetHref(child) else { continue }
                if !definitions.TryGetValue(href, out var target) {
                    throw Fail(child, "clipPath use reference '#$href' was not found")
                }
                if !activeUseIds.Add(href) { throw Fail(child, "use reference '#$href' forms a cycle") }
                try {
                    let useStyle = ResolveStyle(child, parentStyle, viewport)
                    let x = ParseLength(string?(child.Attribute("x")) ?? "0", viewport.Width, useStyle.FontSize, child, "x")
                    let y = ParseLength(string?(child.Attribute("y")) ?? "0", viewport.Height, useStyle.FontSize, child, "y")
                    let useTransform = parentTransform * ParseTransform(string?(child.Attribute("transform")), child) *
                        SvgMatrix.Translate(x, y)
                    AddClipElement(target, useStyle, useTransform, viewport, useStyle.FontSize, clip, ref clipRule, ref foundRule, depth + 1)
                } finally {
                    let _ = activeUseIds.Remove(href)
                }
                continue
            }
            AddClipElement(child, parentStyle, parentTransform, viewport, fontSize, clip, ref clipRule, ref foundRule, depth)
        }
    }

    private func AddClipElement(
        element XElement, parentStyle SvgStyle, parentTransform SvgMatrix, viewport SvgViewport,
        fontSize float64, clip SvgPathData, ref clipRule FillRule, ref foundRule bool, depth int32
    ) {
        let name = LocalName(element)
        if name == "g" {
            let groupStyle = ResolveStyle(element, parentStyle, viewport)
            let nested = parentTransform * ParseTransform(string?(element.Attribute("transform")), element)
            CollectClipChildren(element, groupStyle, nested, viewport, fontSize, clip, ref clipRule, ref foundRule, depth + 1)
            return
        }
        if name is not("path" or "rect" or "circle" or "ellipse" or "line" or "polyline" or "polygon") {
            throw Fail(element, "clipPath child '$name' is not representable")
        }
        let path = ParseGeometry(element, viewport, fontSize, allowEmpty: true)
        if path.IsEmpty { return }
        let transform = parentTransform * ParseTransform(string?(element.Attribute("transform")), element)
        ReserveCurves(path)
        clip.AppendTransformed(path, transform)
        let rule = ResolveStyle(element, parentStyle, viewport).ClipRule
        if !foundRule {
            clipRule = rule
            foundRule = true
        } else if clipRule != rule {
            throw Fail(element, "clip paths cannot mix fill rules")
        }
    }

    private func ParsePaint(value string, opacity float64, bounds SvgBounds, owner XElement) VectorPaint? {
        if IsNone(value) { return nil }
        let trimmed = value.Trim()
        if trimmed.Equals("currentColor", StringComparison.OrdinalIgnoreCase) {
            return VectorPaint.CurrentColor.WithOpacity(opacity)
        }
        if trimmed.StartsWith("url(", StringComparison.OrdinalIgnoreCase) {
            let id = ParseLocalUrl(trimmed, owner, "paint")
            let gradient = ResolveGradient(id, owner)
            return BuildGradientPaint(gradient, opacity, bounds, owner)
        }
        let color = ParseColor(trimmed, owner)
        return VectorPaint(ApplyOpacity(color, opacity))
    }

    private func ResolveGradient(id string, owner XElement) XElement {
        var currentId = id
        let stack = HashSet[string](StringComparer.Ordinal)
        let chain = List[XElement]()
        while true {
            if !gradients.TryGetValue(currentId, out var current) {
                throw Fail(owner, "gradient '#$currentId' was not found")
            }
            if !stack.Add(currentId) {
                throw Fail(current, "gradient references form a cycle")
            }
            chain.Add(current)
            guard let href = GetHref(current) else { break }
            if chain.Count > MaxGradientHops {
                throw Fail(current, "gradient reference depth exceeds $MaxGradientHops")
            }
            currentId = href
        }
        var element = chain[chain.Count - 1]
        for var index = chain.Count - 2; index >= 0; index-- {
            let baseElement = element
            let merged = XElement(chain[index])
            for attribute in baseElement.Attributes() {
                if merged.Attribute(attribute.Name) == nil {
                    merged.SetAttributeValue(attribute.Name, attribute.Value)
                }
            }
            if !merged.Elements().Any() {
                for child in baseElement.Elements() { merged.Add(XElement(child)) }
            }
            element = merged
        }
        return element
    }

    private func BuildGradientPaint(element XElement, opacity float64, bounds SvgBounds, owner XElement) VectorPaint {
        let isLinear = LocalName(element) == "linearGradient"
        let units = string?(element.Attribute("gradientUnits")) ?? "objectBoundingBox"
        if units is not("objectBoundingBox" or "userSpaceOnUse") {
            throw Fail(element, "gradientUnits is not supported")
        }
        let transformText = string?(element.Attribute("gradientTransform"))
        if units == "objectBoundingBox" && !string.IsNullOrWhiteSpace(transformText) {
            throw Fail(element, "objectBoundingBox gradientTransform is not supported")
        }
        let spread = string?(element.Attribute("spreadMethod")) ?? "pad"
        if !spread.Equals("pad", StringComparison.Ordinal) {
            throw Fail(element, "gradient spread methods other than pad are not supported")
        }
        let transform = ParseTransform(transformText, element)
        let det = transform.A * transform.D - transform.B * transform.C
        if !Double.IsFinite(det) || det == 0.0 {
            throw Fail(element, "gradientTransform must be non-singular")
        }

        var gx0 = 0.0
        var gy0 = 0.0
        var gx1 = 0.0
        var gy1 = 0.0
        if isLinear {
            let x0 = ParseGradientCoordinate(string?(element.Attribute("x1")) ?? "0%", units, bounds, true, owner)
            let y0 = ParseGradientCoordinate(string?(element.Attribute("y1")) ?? "0%", units, bounds, false, owner)
            let x1 = ParseGradientCoordinate(string?(element.Attribute("x2")) ?? "100%", units, bounds, true, owner)
            let y1 = ParseGradientCoordinate(string?(element.Attribute("y2")) ?? "0%", units, bounds, false, owner)
            let first = transform.Apply(SvgPoint(x0, y0))
            let second = transform.Apply(SvgPoint(x1, y1))
            ValidateGradientPoint(first, element, "linear gradient start")
            ValidateGradientPoint(second, element, "linear gradient end")
            if float32(first.X) == float32(second.X) && float32(first.Y) == float32(second.Y) {
                throw Fail(element, "linear gradient endpoints must differ")
            }
            gx0 = first.X / viewBoxWidth
            gy0 = first.Y / viewBoxHeight
            gx1 = second.X / viewBoxWidth
            gy1 = second.Y / viewBoxHeight
        } else {
            if element.Attribute("fx") != nil || element.Attribute("fy") != nil || element.Attribute("fr") != nil {
                throw Fail(element, "radial gradient focal attributes are not supported")
            }
            if Math.Abs(transform.B) > 1e-12 || Math.Abs(transform.C) > 1e-12 {
                throw Fail(element, "radial gradientTransform must remain axis-aligned")
            }
            let cx = ParseGradientCoordinate(string?(element.Attribute("cx")) ?? "50%", units, bounds, true, owner)
            let cy = ParseGradientCoordinate(string?(element.Attribute("cy")) ?? "50%", units, bounds, false, owner)
            let radius = ParseGradientRadius(string?(element.Attribute("r")) ?? "50%", units, owner)
            let center = transform.Apply(SvgPoint(cx, cy))
            let rx = Math.Abs(transform.A) * (units == "objectBoundingBox" ? (bounds.MaxX - bounds.MinX) * radius : radius)
            let ry = Math.Abs(transform.D) * (units == "objectBoundingBox" ? (bounds.MaxY - bounds.MinY) * radius : radius)
            ValidateGradientPoint(center, element, "radial gradient center")
            let edge = SvgPoint(center.X + rx, center.Y + ry)
            ValidateGradientPoint(edge, element, "radial gradient edge")
            if float32(edge.X) <= float32(center.X) || float32(edge.Y) <= float32(center.Y) {
                throw Fail(element, "radial gradient radii must remain positive")
            }
            gx0 = center.X / viewBoxWidth
            gy0 = center.Y / viewBoxHeight
            gx1 = Math.Abs(edge.X - center.X) / viewBoxWidth
            gy1 = Math.Abs(edge.Y - center.Y) / viewBoxHeight
        }

        let stopElements = element.Elements().ToList()
        for child in stopElements {
            if LocalName(child) != "stop" { throw Fail(child, "gradient child '${LocalName(child)}' is not supported") }
            if let desc = child.Descendants().FirstOrDefault() {
                throw Fail(desc, "gradient stop child '${LocalName(desc)}' is not supported")
            }
        }
        if stopElements.Count < 2 { throw Fail(element, "gradients must contain at least two stops") }
        let stops = [stopElements.Count]GradientStop
        var currentColorStops []?bool
        var lastOffset = -1.0
        for i in 0 ... stopElements.Count {
            let stopElem = stopElements[i]
            let offset = ParseStopOffset(string?(stopElem.Attribute("offset")) ?? "0", stopElem)
            if offset < lastOffset { throw Fail(stopElem, "gradient stop offsets must be ordered") }
            lastOffset = offset
            let (rawColor, stopOpacity) = ResolveStopStyle(stopElem)
            if stopOpacity < 0.0 || stopOpacity > 1.0 {
                throw Fail(stopElem, "stop opacity must be between zero and one")
            }
            let combinedOpacity = stopOpacity * opacity
            if rawColor.Trim().Equals("currentColor", StringComparison.OrdinalIgnoreCase) {
                let stopsMask = currentColorStops ?? [stopElements.Count]bool
                currentColorStops = stopsMask
                stopsMask[i] = true
                stops[i] = GradientStop(offset, Color.FromNormalized(0.0F, 0.0F, 0.0F, float32(Math.Clamp(combinedOpacity, 0.0, 1.0))))
            } else {
                stops[i] = GradientStop(offset, ApplyOpacity(ParseColor(rawColor, stopElem), combinedOpacity))
            }
        }
        let gradient Gradient = isLinear
            ? cast[Gradient](VectorLinearGradient(gx0, gy0, gx1, gy1, stops, currentColorStops))
            : cast[Gradient](VectorRadialGradient(gx0, gy0, gx1, gy1, stops, currentColorStops))
        return VectorPaint(gradient)
    }

    private func ParseGradientCoordinate(
        value string, units string, bounds SvgBounds, horizontal bool, owner XElement
    ) float64 {
        let text = value.Trim()
        let isPercent = text.EndsWith('%')
        let field = horizontal ? "gradient x" : "gradient y"
        let number = isPercent
            ? ParseLooseNumber(text[.. ^1], owner, field) / 100.0
            : ParseLength(text, 0.0, 16.0, owner, field)
        if units == "objectBoundingBox" {
            return horizontal
                ? bounds.MinX + (bounds.MaxX - bounds.MinX) * number
                : bounds.MinY + (bounds.MaxY - bounds.MinY) * number
        }
        if !isPercent { return number }
        return horizontal ? viewBoxX + viewBoxWidth * number : viewBoxY + viewBoxHeight * number
    }

    private func ParseGradientRadius(value string, units string, owner XElement) float64 {
        let text = value.Trim()
        let radius = if text.EndsWith('%') {
            let pct = ParseLooseNumber(text[.. ^1], owner, "gradient radius") / 100.0
            units == "objectBoundingBox" ? pct : pct * Math.Sqrt((viewBoxWidth * viewBoxWidth + viewBoxHeight * viewBoxHeight) * 0.5)
        } else {
            ParseLength(text, 0.0, 16.0, owner, "gradient radius")
        }
        if !Double.IsFinite(radius) || radius <= 0.0 {
            throw Fail(owner, "radial gradient radius must be positive")
        }
        return radius
    }

    private func ResolveStyle(element XElement, parent SvgStyle, viewport SvgViewport) SvgStyle {
        ReserveDashes(parent.Dashes?.Length ?? 0, element)
        let style = parent.CloneForChild()
        for attribute in element.Attributes() {
            if attribute.Name.Namespace != XNamespace.None { continue }
            let name = attribute.Name.LocalName
            if IsStyleProperty(name) {
                ApplyStyleProperty(style, name, attribute.Value, element, viewport)
            }
        }
        if let inline = string?(element.Attribute("style")) {
            let span = inline.AsSpan()
            if span.IndexOf('{') >= 0 || span.IndexOf('}') >= 0 || span.IndexOf('@') >= 0 {
                throw Fail(element, "CSS selectors and at-rules are not supported")
            }
            var start = 0
            while start < span.Length {
                let nextSemi = span.Slice(start).IndexOf(';')
                let end = nextSemi < 0 ? span.Length : start + nextSemi
                let decl = span.Slice(start, end - start).Trim()
                start = end + 1
                if decl.Length == 0 { continue }
                let sep = decl.IndexOf(':')
                if sep <= 0 { throw Fail(element, "invalid inline style declaration") }
                let key = decl.Slice(0, sep).Trim().ToString().ToLowerInvariant()
                let val = decl.Slice(sep + 1).Trim().ToString()
                ApplyStyleProperty(style, key, val, element, viewport)
            }
        }
        style.Opacity = parent.Opacity * style.LocalOpacity
        if style.Opacity < 0.0 || style.Opacity > 1.0 || !Double.IsFinite(style.Opacity) {
            throw Fail(element, "opacity must be between zero and one")
        }
        return style
    }

    private func ApplyStyleProperty(style SvgStyle, rawKey string, value string, owner XElement, viewport SvgViewport) {
        let key = rawKey.ToLowerInvariant()
        switch key {
            case "fill" { style.Fill = value }
            case "stroke" { style.Stroke = value }
            case "color" {
                let trimmed = value.Trim()
                if !trimmed.Equals("inherit", StringComparison.OrdinalIgnoreCase)
                    && !trimmed.Equals("currentColor", StringComparison.OrdinalIgnoreCase) {
                    style.LocalColor = ParseColor(trimmed, owner)
                }
            }
            case "fill-opacity" { style.FillOpacity = ParseOpacity(value, owner, key) }
            case "stroke-opacity" { style.StrokeOpacity = ParseOpacity(value, owner, key) }
            case "stroke-width" {
                style.StrokeWidth = ParseLength(value, viewport.Diagonal, style.FontSize, owner, key)
                if style.StrokeWidth < 0.0 { throw Fail(owner, "stroke-width cannot be negative") }
            }
            case "stroke-linecap" { style.StrokeCap = ParseCap(value, owner) }
            case "stroke-linejoin" { style.StrokeJoin = ParseJoin(value, owner) }
            case "stroke-miterlimit" {
                style.MiterLimit = ParseLooseNumber(value, owner, key)
                if style.MiterLimit < 1.0 { throw Fail(owner, "stroke-miterlimit must be at least one") }
            }
            case "stroke-dasharray" {
                let dashes = ParseDashArray(value, owner, MaxTotalDashEntries - reservedDashEntries)
                reservedDashEntries += dashes?.Length ?? 0
                style.Dashes = dashes
            }
            case "stroke-dashoffset" {
                style.DashOffset = ParseLength(value, viewport.Diagonal, style.FontSize, owner, key)
            }
            case "fill-rule" { style.FillRule = ParseFillRule(value, owner, key) }
            case "clip-rule" { style.ClipRule = ParseFillRule(value, owner, key) }
            case "opacity" { style.LocalOpacity = ParseOpacity(value, owner, key) }
            case "clip-path" {
                style.ClipPath = IsNone(value) ? nil : value
            }
            case "display" {
                style.DisplayNone = value.Trim().Equals("none", StringComparison.OrdinalIgnoreCase)
            }
            case "visibility" {
                let v = value.Trim()
                style.DisplayNone = v.Equals("hidden", StringComparison.OrdinalIgnoreCase)
                    || v.Equals("collapse", StringComparison.OrdinalIgnoreCase)
            }
            case "vector-effect" {
                style.VectorEffect = switch value.Trim().ToLowerInvariant() {
                    case "none": VectorEffect.None
                    case "non-scaling-stroke": VectorEffect.NonScalingStroke
                    default: throw Fail(owner, "vector-effect '$value' is not supported")
                }
            }
            case "overflow" {
                style.OverflowVisible = value.Trim().Equals("visible", StringComparison.OrdinalIgnoreCase)
            }
            case "font-family" {
                let fam = value.Trim().Trim('\'', '"')
                if fam.Length > 0 { style.FontFamily = fam }
            }
            case "font-size" {
                let sz = ParseLength(value, style.FontSize, style.FontSize, owner, key)
                if sz <= 0.0 { throw Fail(owner, "font-size must be positive") }
                style.FontSize = sz
            }
            case "font-weight" {
                let v = value.Trim().ToLowerInvariant()
                style.FontWeight = switch v {
                    case "normal": 400.0
                    case "bold" or "bolder": 700.0
                    case "lighter": 300.0
                    default: Math.Clamp(ParseLooseNumber(v, owner, key), 100.0, 900.0)
                }
            }
            case "font-style" {
                let v = value.Trim().ToLowerInvariant()
                style.FontStyle = (v is "italic" or "oblique") ? FontStyle.Italic : FontStyle.Normal
            }
            case "letter-spacing" {
                let v = value.Trim()
                style.LetterSpacing = v.Equals("normal", StringComparison.OrdinalIgnoreCase)
                    ? 0.0 : ParseLength(v, viewport.Width, style.FontSize, owner, key)
            }
            case "text-decoration" {
                let v = value.Trim().ToLowerInvariant()
                var dec = TextDecoration.None
                if v.Contains("underline", StringComparison.Ordinal) { dec = dec | TextDecoration.Underline }
                if v.Contains("line-through", StringComparison.Ordinal) { dec = dec | TextDecoration.LineThrough }
                style.TextDecoration = dec
            }
            case "text-anchor" {
                style.TextAnchor = switch value.Trim().ToLowerInvariant() {
                    case "start": VectorTextAnchor.Start
                    case "middle": VectorTextAnchor.Middle
                    case "end": VectorTextAnchor.End
                    default: throw Fail(owner, "text-anchor '$value' is not supported")
                }
            }
            case "dominant-baseline", "alignment-baseline" {
                let v = value.Trim().ToLowerInvariant()
                style.DominantBaseline = switch v {
                    case "central" or "middle": VectorTextBaseline.Central
                    case "hanging" or "text-before-edge" or "text-top": VectorTextBaseline.Hanging
                    default: VectorTextBaseline.Alphabetic
                }
            }
            case "color-interpolation", "color-interpolation-filters", "shape-rendering",
                "enable-background", "stop-color", "stop-opacity", "pointer-events",
                "text-rendering", "image-rendering", "paint-order", "isolation", "mix-blend-mode" { }
            default {
                throw Fail(owner, "style property '$key' is not supported")
            }
        }
    }

    private func ReserveDashes(count int32, owner XElement) {
        if count > MaxTotalDashEntries - reservedDashEntries {
            throw Fail(owner, "dash entry count exceeds $MaxTotalDashEntries")
        }
        reservedDashEntries += count
    }

    private func ParseTransform(value string?, owner XElement) SvgMatrix {
        if string.IsNullOrWhiteSpace(value) { return SvgMatrix.Identity }
        var scanner = SvgScanner(value, cast[IXmlLineInfo](owner), "transform")
        var result = SvgMatrix.Identity
        while scanner.TryReadTransformName(out var name) {
            scanner.ReadTransformArguments(transformScratch)
            let matrix = BuildTransformMatrix(name, transformScratch, owner)
            result *= matrix
        }
        scanner.RequireEnd()
        return result
    }

    shared {
        private func ApplyOpacity(color Color, opacity float64) Color {
            let clamped = Math.Clamp(opacity, 0.0, 1.0)
            return clamped >= 1.0 ? color : color.WithAlpha(float64(color.A) * clamped)
        }

        private func ParseColor(value string, owner XElement) Color {
            guard let color = Color.TryParse(value) else {
                throw Fail(owner, "color '$value' is invalid or unsupported")
            }
            return color
        }

        private func GetHref(element XElement) string? {
            let raw = (string?(element.Attribute("href"))
                ?? string?(element.Attribute(XName.Get("href", "http://www.w3.org/1999/xlink"))))?.Trim()
            if string.IsNullOrEmpty(raw) { return nil }
            if raw.StartsWith("#", StringComparison.Ordinal) { return raw[1 ..] }
            throw SvgParseException("external SVG references are not allowed")
        }

        private func ValidateGradientPoint(point SvgPoint, owner XElement, field string) {
            if !point.IsFinite || !Single.IsFinite(float32(point.X)) || !Single.IsFinite(float32(point.Y)) {
                throw Fail(owner, "$field is not representable as float32")
            }
        }

        private func ResolveStopStyle(element XElement) (string, float64) {
            var color = string?(element.Attribute("stop-color")) ?? "#000000"
            var opacity = ParseLooseNumber(string?(element.Attribute("stop-opacity")) ?? "1", element, "stop-opacity")
            guard let style = string?(element.Attribute("style")) else { return (color, opacity) }
            let span = style.AsSpan()
            var start = 0
            while start < span.Length {
                let nextSemi = span.Slice(start).IndexOf(';')
                let end = nextSemi < 0 ? span.Length : start + nextSemi
                let decl = span.Slice(start, end - start).Trim()
                start = end + 1
                if decl.Length == 0 { continue }
                let sep = decl.IndexOf(':')
                if sep <= 0 { throw Fail(element, "invalid inline style declaration") }
                let key = decl.Slice(0, sep).Trim().ToString().ToLowerInvariant()
                let value = decl.Slice(sep + 1).Trim().ToString()
                if key == "stop-color" { color = value }
                else if key == "stop-opacity" { opacity = ParseLooseNumber(value, element, "stop-opacity") }
                else { throw Fail(element, "style property '$key' is not supported") }
            }
            return (color, opacity)
        }

        private func IsStyleProperty(name string) bool -> name.ToLowerInvariant() is
            "fill" or "stroke" or "color" or "fill-opacity" or "stroke-opacity" or "stroke-width"
            or "stroke-linecap" or "stroke-linejoin" or "stroke-miterlimit" or "stroke-dasharray"
            or "stroke-dashoffset" or "fill-rule" or "clip-rule" or "opacity" or "clip-path"
            or "display" or "visibility" or "color-interpolation" or "color-interpolation-filters"
            or "shape-rendering" or "overflow" or "enable-background" or "vector-effect"
            or "stop-color" or "stop-opacity" or "font-family" or "font-size" or "font-weight"
            or "font-style" or "letter-spacing" or "text-decoration" or "text-anchor"
            or "dominant-baseline" or "alignment-baseline" or "pointer-events"
            or "text-rendering" or "image-rendering" or "paint-order" or "isolation" or "mix-blend-mode"

        private func ParseDashArray(value string, owner XElement, remaining int32) ([]float64)? {
            if value.Trim().Equals("none", StringComparison.OrdinalIgnoreCase) { return nil }
            var scanner = SvgScanner(value, cast[IXmlLineInfo](owner), "stroke-dasharray")
            let raw = List[float64]()
            while scanner.TryReadNumber(out var number) {
                if raw.Count >= MaxDashEntries {
                    throw Fail(owner, "stroke-dasharray entry count exceeds $MaxDashEntries")
                }
                if number < 0.0 { throw Fail(owner, "stroke-dasharray values must be non-negative") }
                raw.Add(number)
            }
            let count = raw.Count
            if count == 0 { throw Fail(owner, "stroke-dasharray values must be non-negative") }
            let normalizedCount = count % 2 == 0 ? count : count * 2
            if normalizedCount > MaxDashEntries {
                throw Fail(owner, "stroke-dasharray entry count exceeds $MaxDashEntries")
            }
            if normalizedCount > remaining {
                throw Fail(owner, "dash entry count exceeds $MaxTotalDashEntries")
            }
            var allZero = true
            let result = [normalizedCount]float64
            for i in 0 ... count {
                let v = raw[i]
                if v != 0.0 { allZero = false }
                result[i] = v
                if normalizedCount != count { result[count + i] = v }
            }
            if allZero { throw Fail(owner, "stroke-dasharray cannot contain only zero values") }
            return result
        }

        private func IsNone(value string) bool -> value.Trim().Equals("none", StringComparison.OrdinalIgnoreCase)

        private func ParseLocalUrl(value string, owner XElement, field string) string {
            let text = value.Trim()
            if !text.StartsWith("url(", StringComparison.OrdinalIgnoreCase) || !text.EndsWith(')') {
                throw Fail(owner, "$field must use a local url(#id)")
            }
            let id = text[4 .. ^1].Trim().Trim('\'', '"')
            if id.StartsWith('#') && id.Length > 1 && !id[1 ..].Contains('#') { return id[1 ..] }
            throw Fail(owner, "$field must use a local url(#id)")
        }

        private func ParseCap(value string, owner XElement) StrokeCap -> switch value.Trim().ToLowerInvariant() {
            case "butt": StrokeCap.Butt
            case "round": StrokeCap.Round
            case "square": StrokeCap.Square
            default: throw Fail(owner, "stroke-linecap '$value' is not supported")
        }

        private func ParseJoin(value string, owner XElement) StrokeJoin -> switch value.Trim().ToLowerInvariant() {
            case "miter": StrokeJoin.Miter
            case "round": StrokeJoin.Round
            case "bevel": StrokeJoin.Bevel
            default: throw Fail(owner, "stroke-linejoin '$value' is not supported")
        }

        private func ParseFillRule(value string, owner XElement, field string) FillRule -> switch value.Trim().ToLowerInvariant() {
            case "nonzero": FillRule.NonZero
            case "evenodd": FillRule.EvenOdd
            default: throw Fail(owner, "$field '$value' is not supported")
        }

        private func ParseStopOffset(value string, owner XElement) float64 {
            let text = value.Trim()
            let result = text.EndsWith('%')
                ? ParseLooseNumber(text[.. ^1], owner, "stop offset") / 100.0
                : ParseLooseNumber(text, owner, "stop offset")
            if !Double.IsFinite(result) || result < 0.0 || result > 1.0 {
                throw Fail(owner, "gradient stop offset must be between zero and one")
            }
            return result
        }

        private func ParseOpacity(value string, owner XElement, field string) float64 {
            let result = ParseLooseNumber(value, owner, field)
            if result < 0.0 || result > 1.0 { throw Fail(owner, "$field must be between zero and one") }
            return result
        }

        private func ParseLooseNumber(value string, owner XElement, field string) float64 {
            let span = value.AsSpan().Trim()
            if span.Length > 0 && span[span.Length - 1] == '%' {
                return ParseLooseNumberSpan(span.Slice(0, span.Length - 1), owner, field) / 100.0
            }
            return ParseLooseNumberSpan(span, owner, field)
        }

        private func ParseLooseNumberSpan(span ReadOnlySpan[char], owner XElement, field string) float64 {
            if !float64.TryParse(span, NumberStyles.Float, CultureInfo.InvariantCulture, out var result)
                || !Double.IsFinite(result) {
                throw Fail(owner, "$field must be a finite number")
            }
            return result
        }

        private func ParseLength(value string, basis float64, fontSize float64, owner XElement, field string) float64 {
            let span = value.AsSpan().Trim()
            if span.Length == 0 { throw Fail(owner, "$field must be a finite number") }
            if span[span.Length - 1] == '%' {
                if basis <= 0.0 {
                    throw Fail(owner, "$field percentages are not supported without a relative basis")
                }
                return ParseLooseNumberSpan(span.Slice(0, span.Length - 1), owner, field) / 100.0 * basis
            }
            if span.Length > 1 && (span[span.Length - 1] is 'q' or 'Q') && char.IsDigit(span[span.Length - 2]) {
                return ParseLooseNumberSpan(span.Slice(0, span.Length - 1), owner, field) * (96.0 / 101.6)
            }
            if span.Length > 2 {
                let tail = span.Slice(span.Length - 2)
                var factor = 0.0
                if tail.Equals("px", StringComparison.OrdinalIgnoreCase) { factor = 1.0 }
                else if tail.Equals("pt", StringComparison.OrdinalIgnoreCase) { factor = 96.0 / 72.0 }
                else if tail.Equals("pc", StringComparison.OrdinalIgnoreCase) { factor = 16.0 }
                else if tail.Equals("in", StringComparison.OrdinalIgnoreCase) { factor = 96.0 }
                else if tail.Equals("cm", StringComparison.OrdinalIgnoreCase) { factor = 96.0 / 2.54 }
                else if tail.Equals("mm", StringComparison.OrdinalIgnoreCase) { factor = 96.0 / 25.4 }
                else if tail.Equals("em", StringComparison.OrdinalIgnoreCase) { factor = fontSize }
                else if tail.Equals("ex", StringComparison.OrdinalIgnoreCase) { factor = fontSize * 0.5 }
                if factor != 0.0 {
                    return ParseLooseNumberSpan(span.Slice(0, span.Length - 2), owner, field) * factor
                }
            }
            return ParseLooseNumberSpan(span, owner, field)
        }

        private func ParseNumberList(value string, owner XElement, field string) List[float64] {
            var scanner = SvgScanner(value, cast[IXmlLineInfo](owner), field)
            let values = List[float64]()
            while scanner.TryReadNumber(out var number) { values.Add(number) }
            return values
        }

        private func BuildTransformMatrix(name string, values IReadOnlyList[float64], owner XElement) SvgMatrix {
            let matrix = switch name {
                case "matrix" when values.Count == 6:
                    SvgMatrix(values[0], values[1], values[2], values[3], values[4], values[5])
                case "translate" when values.Count is 1 or 2:
                    SvgMatrix.Translate(values[0], values.Count == 2 ? values[1] : 0.0)
                case "scale" when values.Count is 1 or 2:
                    SvgMatrix(values[0], 0.0, 0.0, values.Count == 2 ? values[1] : values[0], 0.0, 0.0)
                case "rotate" when values.Count is 1 or 3:
                    RotateMatrix(values)
                case "skewx" when values.Count == 1:
                    SvgMatrix(1.0, 0.0, Math.Tan(values[0] * Math.PI / 180.0), 1.0, 0.0, 0.0)
                case "skewy" when values.Count == 1:
                    SvgMatrix(1.0, Math.Tan(values[0] * Math.PI / 180.0), 0.0, 1.0, 0.0, 0.0)
                default: throw Fail(owner, "transform '$name' has invalid arguments")
            }
            if !Double.IsFinite(matrix.A) || !Double.IsFinite(matrix.B) || !Double.IsFinite(matrix.C)
                || !Double.IsFinite(matrix.D) || !Double.IsFinite(matrix.E) || !Double.IsFinite(matrix.F) {
                throw Fail(owner, "transform contains a non-finite value")
            }
            return matrix
        }

        private func RotateMatrix(values IReadOnlyList[float64]) SvgMatrix {
            let radians = values[0] * Math.PI / 180.0
            let rotation = SvgMatrix(Math.Cos(radians), Math.Sin(radians), -Math.Sin(radians), Math.Cos(radians), 0.0, 0.0)
            if values.Count == 1 { return rotation }
            return SvgMatrix.Translate(values[1], values[2]) * rotation * SvgMatrix.Translate(-values[1], -values[2])
        }

        private func ComputeSvgViewportTransform(
            dstX float64, dstY float64, dstW float64, dstH float64,
            vbX float64, vbY float64, vbW float64, vbH float64,
            preserveAspectRatio string, owner XElement
        ) SvgMatrix {
            let parts = preserveAspectRatio.Split(' ', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            let align = parts.Length > 0 ? parts[0] : "xMidYMid"
            let meetOrSlice = parts.Length > 1 ? parts[1] : "meet"
            if align.Equals("none", StringComparison.OrdinalIgnoreCase) {
                let sx = dstW / vbW
                let sy = dstH / vbH
                return SvgMatrix(sx, 0.0, 0.0, sy, dstX - vbX * sx, dstY - vbY * sy)
            }
            let slice = meetOrSlice.Equals("slice", StringComparison.OrdinalIgnoreCase)
            let rawSx = dstW / vbW
            let rawSy = dstH / vbH
            let scale = slice ? Math.Max(rawSx, rawSy) : Math.Min(rawSx, rawSy)
            let alignX = if align.StartsWith("xMin", StringComparison.OrdinalIgnoreCase) { 0.0 }
                else if align.StartsWith("xMax", StringComparison.OrdinalIgnoreCase) { 1.0 }
                else { 0.5 }
            let alignY = if align.EndsWith("YMin", StringComparison.OrdinalIgnoreCase) { 0.0 }
                else if align.EndsWith("YMax", StringComparison.OrdinalIgnoreCase) { 1.0 }
                else { 0.5 }
            let tx = dstX + (dstW - vbW * scale) * alignX - vbX * scale
            let ty = dstY + (dstH - vbH * scale) * alignY - vbY * scale
            return SvgMatrix(scale, 0.0, 0.0, scale, tx, ty)
        }
    }
}
