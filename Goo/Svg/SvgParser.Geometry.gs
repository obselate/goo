package Goo

import System
import System.Collections.Generic
import System.Text
import System.Xml
import System.Xml.Linq

internal partial class SvgParser {
    private func ParseGeometry(element XElement, viewport SvgViewport, fontSize float64, allowEmpty bool) SvgPathData ->
        switch LocalName(element) {
            case "path": {
                let d = string?(element.Attribute("d"))
                if string.IsNullOrWhiteSpace(d) {
                    if allowEmpty { SvgPathData() } else { throw Fail(element, "path requires d") }
                } else {
                    SvgPathParser.Parse(d, cast[IXmlLineInfo](element), allowEmpty)
                }
            }
            case "rect": ParseRect(element, viewport, fontSize)
            case "circle": ParseEllipse(element, true, viewport, fontSize)
            case "ellipse": ParseEllipse(element, false, viewport, fontSize)
            case "line": ParseLine(element, viewport, fontSize)
            case "polyline": ParsePoly(element, false)
            case "polygon": ParsePoly(element, true)
            default: throw Fail(element, "'${LocalName(element)}' is not geometry")
        }

    private func ParseTextNode(
        element XElement, parent ParsedSvgNode, inherited SvgStyle, viewport SvgViewport, depth int32
    ) {
        let style = ResolveStyle(element, inherited, viewport)
        if style.DisplayNone { return }
        let baseX = ParseLength(string?(element.Attribute("x")) ?? "0", viewport.Width, style.FontSize, element, "x")
        let baseY = ParseLength(string?(element.Attribute("y")) ?? "0", viewport.Height, style.FontSize, element, "y")
        let baseDx = ParseLength(string?(element.Attribute("dx")) ?? "0", viewport.Width, style.FontSize, element, "dx")
        let baseDy = ParseLength(string?(element.Attribute("dy")) ?? "0", viewport.Height, style.FontSize, element, "dy")
        let preserveSpace = string.Equals(
            string?(element.Attribute(XName.Get("space", "http://www.w3.org/XML/1998/namespace"))),
            "preserve", StringComparison.OrdinalIgnoreCase)
        let transform = ParseTransform(string?(element.Attribute("transform")), element)

        let inlineSpans = List[VectorTextSpan]()
        let extraNodes = List[(XElement, SvgStyle, float64, float64, string)]()
        var hasStyledSpan = false
        var curX = baseX + baseDx
        var curY = baseY + baseDy
        for child in element.Nodes() {
            if let textPart = child as XText {
                let content = NormalizeSvgText(textPart.Value, preserveSpace)
                if content.Length > 0 {
                    inlineSpans.Add(MakeTextSpan(content, style, element))
                }
            } else if let childElem = child as XElement {
                let childName = LocalName(childElem)
                if childName is "title" or "desc" or "metadata" { continue }
                if childName != "tspan" {
                    throw Fail(childElem, "SVG text child '$childName' is not supported")
                }
                let spanStyle = ResolveStyle(childElem, style, viewport)
                if spanStyle.DisplayNone { continue }
                let spanPreserve = preserveSpace || string.Equals(
                    string?(childElem.Attribute(XName.Get("space", "http://www.w3.org/XML/1998/namespace"))),
                    "preserve", StringComparison.OrdinalIgnoreCase)
                let spanText = NormalizeSvgText(childElem.Value, spanPreserve)
                let xAttr = string?(childElem.Attribute("x"))
                let yAttr = string?(childElem.Attribute("y"))
                let dxAttr = string?(childElem.Attribute("dx"))
                let dyAttr = string?(childElem.Attribute("dy"))
                if xAttr != nil || yAttr != nil || dxAttr != nil || dyAttr != nil {
                    let nx = xAttr != nil ? ParseLength(xAttr, viewport.Width, spanStyle.FontSize, childElem, "x") : curX
                    let ny = yAttr != nil ? ParseLength(yAttr, viewport.Height, spanStyle.FontSize, childElem, "y") : curY
                    let dx = dxAttr != nil ? ParseLength(dxAttr, viewport.Width, spanStyle.FontSize, childElem, "dx") : 0.0
                    let dy = dyAttr != nil ? ParseLength(dyAttr, viewport.Height, spanStyle.FontSize, childElem, "dy") : 0.0
                    curX = nx + dx
                    curY = ny + dy
                    if spanText.Length > 0 {
                        extraNodes.Add((childElem, spanStyle, curX, curY, spanText))
                    }
                } else if spanText.Length > 0 {
                    hasStyledSpan = true
                    inlineSpans.Add(MakeTextSpan(spanText, spanStyle, childElem))
                }
            }
        }
        if inlineSpans.Count == 0 && extraNodes.Count == 0 { return }

        let primary = AddNode(parent, transform, style.LocalOpacity, style.LocalColor, element)
        if inlineSpans.Count > 0 {
            let (fill, strokeWidth, strokeColor) = ResolveTextPaint(style, element)
            let joined = if inlineSpans.Count == 1 { inlineSpans[0].Content } else {
                let sb = StringBuilder()
                for i in 0 ... inlineSpans.Count { sb.Append(inlineSpans[i].Content) }
                sb.ToString()
            }
            primary.Text = VectorText(
                baseX + baseDx, baseY + baseDy, style.TextAnchor, style.DominantBaseline,
                style.FontFamily, style.FontSize, style.FontWeight, style.FontStyle,
                style.LetterSpacing, style.TextDecoration, fill, strokeWidth, strokeColor,
                joined, hasStyledSpan ? inlineSpans.ToArray() : nil
            )
        }
        for i in 0 ... extraNodes.Count {
            let (elem, spanStyle, sx, sy, text) = extraNodes[i]
            let sub = AddNode(primary, SvgMatrix.Identity, spanStyle.LocalOpacity, spanStyle.LocalColor, elem)
            let (fill, strokeWidth, strokeColor) = ResolveTextPaint(spanStyle, elem)
            sub.Text = VectorText(
                sx, sy, spanStyle.TextAnchor, spanStyle.DominantBaseline,
                spanStyle.FontFamily, spanStyle.FontSize, spanStyle.FontWeight, spanStyle.FontStyle,
                spanStyle.LetterSpacing, spanStyle.TextDecoration, fill, strokeWidth, strokeColor,
                text, nil
            )
        }
        if let clip = style.ClipPath {
            ApplyClip(primary, clip, element, viewport, style.FontSize)
        }
    }

    private func ResolveTextPaint(style SvgStyle, owner XElement) (VectorPaint?, float64, Color) {
        let empty = SvgBounds(0.0, 0.0, 0.0, 0.0, false)
        let fill = ParsePaint(style.Fill, style.FillOpacity, empty, owner)
        var strokeWidth = 0.0
        var strokeColor = Color.Transparent
        if let rawStroke = style.Stroke && !IsNone(rawStroke) {
            if let strokePaint = ParsePaint(rawStroke, style.StrokeOpacity, empty, owner) && strokePaint.Gradient == nil {
                strokeWidth = style.StrokeWidth
                strokeColor = strokePaint.IsCurrentColor ? (style.LocalColor ?? Color.Black) : strokePaint.Color
            }
        }
        return (fill, strokeWidth, strokeColor)
    }

    private func MakeTextSpan(content string, style SvgStyle, owner XElement) VectorTextSpan {
        let (fill, strokeWidth, strokeColor) = ResolveTextPaint(style, owner)
        return VectorTextSpan(
            content, style.FontFamily, style.FontSize, style.FontWeight, style.FontStyle,
            style.LetterSpacing, style.TextDecoration, fill, strokeWidth, strokeColor
        )
    }

    shared {
        private func NormalizeSvgText(raw string, preserve bool) string {
            if raw.Length == 0 { return "" }
            if preserve { return raw.Replace('\r', ' ').Replace('\n', ' ').Replace('\t', ' ') }
            let sb = StringBuilder(raw.Length)
            var lastSpace = false
            for i in 0 ... raw.Length {
                let ch = raw[i]
                if ch is '\r' or '\n' or '\t' or ' ' {
                    if !lastSpace && sb.Length > 0 {
                        sb.Append(' ')
                        lastSpace = true
                    }
                } else {
                    sb.Append(ch)
                    lastSpace = false
                }
            }
            if sb.Length > 0 && sb[sb.Length - 1] == ' ' { sb.Length = sb.Length - 1 }
            return sb.ToString()
        }

        private func MakeRectPath(x float64, y float64, width float64, height float64) SvgPathData {
            let path = SvgPathData()
            var count = 0
            let p0 = SvgPoint(x, y)
            let p1 = SvgPoint(x + width, y)
            let p2 = SvgPoint(x + width, y + height)
            let p3 = SvgPoint(x, y + height)
            path.AddLine(p0, p1, ref count, MaxCurves)
            path.AddLine(p1, p2, ref count, MaxCurves)
            path.AddLine(p2, p3, ref count, MaxCurves)
            path.AddLine(p3, p0, ref count, MaxCurves)
            path.FinishContour(0, true)
            return path
        }

        private func ParseLine(element XElement, viewport SvgViewport, fontSize float64) SvgPathData {
            let x1 = ParseLength(string?(element.Attribute("x1")) ?? "0", viewport.Width, fontSize, element, "x1")
            let y1 = ParseLength(string?(element.Attribute("y1")) ?? "0", viewport.Height, fontSize, element, "y1")
            let x2 = ParseLength(string?(element.Attribute("x2")) ?? "0", viewport.Width, fontSize, element, "x2")
            let y2 = ParseLength(string?(element.Attribute("y2")) ?? "0", viewport.Height, fontSize, element, "y2")
            let path = SvgPathData()
            var count = 0
            path.AddLine(SvgPoint(x1, y1), SvgPoint(x2, y2), ref count, MaxCurves)
            path.FinishContour(0, false)
            return path
        }

        private func ParsePoly(element XElement, close bool) SvgPathData {
            let raw = string?(element.Attribute("points")) ?? ""
            if string.IsNullOrWhiteSpace(raw) { return SvgPathData() }
            let values = ParseNumberList(raw, element, "points")
            if values.Count == 0 { return SvgPathData() }
            if values.Count < 4 || values.Count % 2 != 0 {
                throw Fail(element, "polyline and polygon points require pairs")
            }
            let path = SvgPathData()
            var count = 0
            let first = SvgPoint(values[0], values[1])
            var prev = first
            for var index = 2; index < values.Count; index += 2 {
                let next = SvgPoint(values[index], values[index + 1])
                path.AddLine(prev, next, ref count, MaxCurves)
                prev = next
            }
            if close { path.AddLine(prev, first, ref count, MaxCurves) }
            path.FinishContour(0, close)
            return path
        }

        private func ParseRect(element XElement, viewport SvgViewport, fontSize float64) SvgPathData {
            let x = ParseLength(string?(element.Attribute("x")) ?? "0", viewport.Width, fontSize, element, "x")
            let y = ParseLength(string?(element.Attribute("y")) ?? "0", viewport.Height, fontSize, element, "y")
            let width = ParseLength(string?(element.Attribute("width")) ?? "0", viewport.Width, fontSize, element, "width")
            let height = ParseLength(string?(element.Attribute("height")) ?? "0", viewport.Height, fontSize, element, "height")
            if width < 0.0 || height < 0.0 {
                throw Fail(element, "rect width and height cannot be negative")
            }
            if width == 0.0 || height == 0.0 { return SvgPathData() }
            var rx = ParseLength(string?(element.Attribute("rx")) ?? "0", viewport.Width, fontSize, element, "rx")
            var ry = ParseLength(string?(element.Attribute("ry")) ?? "0", viewport.Height, fontSize, element, "ry")
            if rx < 0.0 || ry < 0.0 { throw Fail(element, "rect corner radii cannot be negative") }
            if rx == 0.0 && ry != 0.0 { rx = ry }
            if ry == 0.0 && rx != 0.0 { ry = rx }
            rx = Math.Min(rx, width * 0.5)
            ry = Math.Min(ry, height * 0.5)
            if rx == 0.0 && ry == 0.0 { return MakeRectPath(x, y, width, height) }
            let path = SvgPathData()
            var count = 0
            let p0 = SvgPoint(x + rx, y)
            let p1 = SvgPoint(x + width - rx, y)
            let p2 = SvgPoint(x + width, y + ry)
            let p3 = SvgPoint(x + width, y + height - ry)
            let p4 = SvgPoint(x + width - rx, y + height)
            let p5 = SvgPoint(x + rx, y + height)
            let p6 = SvgPoint(x, y + height - ry)
            let p7 = SvgPoint(x, y + ry)
            path.AddLine(p0, p1, ref count, MaxCurves)
            path.AddCubic(p1, SvgPoint(p1.X + EllipseControlRatio * rx, p1.Y), SvgPoint(p2.X, p2.Y - EllipseControlRatio * ry), p2, ref count, MaxCurves)
            path.AddLine(p2, p3, ref count, MaxCurves)
            path.AddCubic(p3, SvgPoint(p3.X, p3.Y + EllipseControlRatio * ry), SvgPoint(p4.X + EllipseControlRatio * rx, p4.Y), p4, ref count, MaxCurves)
            path.AddLine(p4, p5, ref count, MaxCurves)
            path.AddCubic(p5, SvgPoint(p5.X - EllipseControlRatio * rx, p5.Y), SvgPoint(p6.X, p6.Y + EllipseControlRatio * ry), p6, ref count, MaxCurves)
            path.AddLine(p6, p7, ref count, MaxCurves)
            path.AddCubic(p7, SvgPoint(p7.X, p7.Y - EllipseControlRatio * ry), SvgPoint(p0.X - EllipseControlRatio * rx, p0.Y), p0, ref count, MaxCurves)
            path.FinishContour(0, true)
            return path
        }

        private func ParseEllipse(element XElement, circle bool, viewport SvgViewport, fontSize float64) SvgPathData {
            let cx = ParseLength(string?(element.Attribute("cx")) ?? "0", viewport.Width, fontSize, element, "cx")
            let cy = ParseLength(string?(element.Attribute("cy")) ?? "0", viewport.Height, fontSize, element, "cy")
            let rx = circle
                ? ParseLength(string?(element.Attribute("r")) ?? "0", viewport.Diagonal, fontSize, element, "r")
                : ParseLength(string?(element.Attribute("rx")) ?? "0", viewport.Width, fontSize, element, "rx")
            let ry = circle ? rx : ParseLength(string?(element.Attribute("ry")) ?? "0", viewport.Height, fontSize, element, "ry")
            if rx < 0.0 || ry < 0.0 { throw Fail(element, "ellipse radii cannot be negative") }
            if rx == 0.0 || ry == 0.0 { return SvgPathData() }
            let path = SvgPathData()
            var count = 0
            let p0 = SvgPoint(cx + rx, cy)
            let p1 = SvgPoint(cx, cy + ry)
            let p2 = SvgPoint(cx - rx, cy)
            let p3 = SvgPoint(cx, cy - ry)
            path.AddCubic(p0, SvgPoint(cx + rx, cy + EllipseControlRatio * ry), SvgPoint(cx + EllipseControlRatio * rx, cy + ry), p1, ref count, MaxCurves)
            path.AddCubic(p1, SvgPoint(cx - EllipseControlRatio * rx, cy + ry), SvgPoint(cx - rx, cy + EllipseControlRatio * ry), p2, ref count, MaxCurves)
            path.AddCubic(p2, SvgPoint(cx - rx, cy - EllipseControlRatio * ry), SvgPoint(cx - EllipseControlRatio * rx, cy - ry), p3, ref count, MaxCurves)
            path.AddCubic(p3, SvgPoint(cx + EllipseControlRatio * rx, cy - ry), SvgPoint(cx + rx, cy - EllipseControlRatio * ry), p0, ref count, MaxCurves)
            path.FinishContour(0, true)
            return path
        }
    }
}
