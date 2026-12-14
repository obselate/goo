package Goo

import System
import System.Collections.Generic
import System.IO
import System.Linq
import System.Security
import System.Text
import System.Xml
import System.Xml.Linq

internal sealed class SvgStyle {
    internal var Fill string = "#000000"
    internal var Stroke string?
    internal var FillOpacity float64 = 1.0
    internal var StrokeOpacity float64 = 1.0
    internal var StrokeWidth float64 = 1.0
    internal var StrokeCap StrokeCap
    internal var StrokeJoin StrokeJoin
    internal var MiterLimit float64 = 4.0
    internal var DashOffset float64
    internal var Dashes ([]float64)?
    internal var VectorEffect VectorEffect
    internal var FillRule FillRule
    internal var ClipRule FillRule
    internal var Opacity float64 = 1.0
    internal var LocalOpacity float64 = 1.0
    internal var ClipPath string?
    internal var LocalColor Color?
    internal var DisplayNone bool
    internal var OverflowVisible bool
    internal var FontFamily string?
    internal var FontSize float64 = 16.0
    internal var FontWeight float64 = 400.0
    internal var FontStyle FontStyle
    internal var LetterSpacing float64
    internal var TextDecoration TextDecoration
    internal var TextAnchor VectorTextAnchor = VectorTextAnchor.Start
    internal var DominantBaseline VectorTextBaseline = VectorTextBaseline.Alphabetic

    internal func CloneForChild() SvgStyle -> SvgStyle{
        Fill: Fill,
        Stroke: Stroke,
        FillOpacity: FillOpacity,
        StrokeOpacity: StrokeOpacity,
        StrokeWidth: StrokeWidth,
        StrokeCap: StrokeCap,
        StrokeJoin: StrokeJoin,
        MiterLimit: MiterLimit,
        DashOffset: DashOffset,
        Dashes: Dashes,
        VectorEffect: VectorEffect.None,
        FillRule: FillRule,
        ClipRule: ClipRule,
        Opacity: Opacity,
        LocalOpacity: 1.0,
        ClipPath: nil,
        LocalColor: nil,
        DisplayNone: DisplayNone,
        OverflowVisible: false,
        FontFamily: FontFamily,
        FontSize: FontSize,
        FontWeight: FontWeight,
        FontStyle: FontStyle,
        LetterSpacing: LetterSpacing,
        TextDecoration: TextDecoration,
        TextAnchor: TextAnchor,
        DominantBaseline: DominantBaseline,
    }
}

internal sealed class ParsedSvgNode {
    internal let Children List[ParsedSvgNode] = List[ParsedSvgNode]()
    internal var Transform SvgMatrix = SvgMatrix.Identity
    internal var Opacity float64 = 1.0
    internal var LocalColor Color?
    internal var PathData SvgPathData?
    internal var IsPath bool
    internal var Fill Paint?
    internal var FillOpacity float64 = 1.0
    internal var Stroke Stroke?
    internal var StrokeOpacity float64 = 1.0
    internal var FillRule FillRule
    internal var ClipPath SvgPathData?
    internal var ClipRule FillRule
    internal var Text VectorText?
    internal var TransformTrack uint32 = VectorAnimationFlags.MissingIndex
    internal var OpacityTrack uint32 = VectorAnimationFlags.MissingIndex
    internal var MorphTrack uint32 = VectorAnimationFlags.MissingIndex
    internal var FillTrack uint32 = VectorAnimationFlags.MissingIndex
    internal var StrokeColorTrack uint32 = VectorAnimationFlags.MissingIndex
    internal var StrokePropTrack uint32 = VectorAnimationFlags.MissingIndex
    internal var Index int32

    internal func ComputeBounds() SvgBounds {
        var result = PathData?.Bounds() ?? SvgBounds(0.0, 0.0, 0.0, 0.0, false)
        for i in 0 ... Children.Count {
            let child = Children[i]
            let cb = child.ComputeBounds()
            if !cb.Valid { continue }
            if child.Transform.IsIdentity {
                result = result.Union(cb)
            } else {
                let p0 = child.Transform.Apply(SvgPoint(cb.MinX, cb.MinY))
                let p1 = child.Transform.Apply(SvgPoint(cb.MaxX, cb.MinY))
                let p2 = child.Transform.Apply(SvgPoint(cb.MinX, cb.MaxY))
                let p3 = child.Transform.Apply(SvgPoint(cb.MaxX, cb.MaxY))
                let minX = Math.Min(Math.Min(p0.X, p1.X), Math.Min(p2.X, p3.X))
                let minY = Math.Min(Math.Min(p0.Y, p1.Y), Math.Min(p2.Y, p3.Y))
                let maxX = Math.Max(Math.Max(p0.X, p1.X), Math.Max(p2.X, p3.X))
                let maxY = Math.Max(Math.Max(p0.Y, p1.Y), Math.Max(p2.Y, p3.Y))
                result = result.Union(SvgBounds(minX, minY, maxX, maxY, true))
            }
        }
        return result
    }
}

internal partial class SvgParser {
    private let definitions Dictionary[string, XElement] = Dictionary[string, XElement](StringComparer.Ordinal)
    private let gradients Dictionary[string, XElement] = Dictionary[string, XElement](StringComparer.Ordinal)
    private let clips Dictionary[string, XElement] = Dictionary[string, XElement](StringComparer.Ordinal)
    private let activeUseIds HashSet[string] = HashSet[string](StringComparer.Ordinal)
    private let nodes List[ParsedSvgNode] = List[ParsedSvgNode]()
    private let animationPaints List[VectorAnimationPaint] = List[VectorAnimationPaint]()
    private let animationStrokes List[VectorAnimationStroke] = List[VectorAnimationStroke]()
    private let animationTracks List[VectorAnimationTrack] = List[VectorAnimationTrack]()
    private let animationKeyframes List[VectorAnimationKeyframe] = List[VectorAnimationKeyframe]()
    private let morphCurves List[VectorAnimationCurve] = List[VectorAnimationCurve]()
    private let animationDashes List[float32] = List[float32]()
    private let transformScratch List[float64] = List[float64](6)
    private var reservedCurveCount int32
    private var reservedDashEntries int32
    private var reservedAnimationTracks int32
    private var reservedAnimationKeyframes int32
    private var reservedMorphCurves int64
    private var viewBoxX float64
    private var viewBoxY float64
    private var viewBoxWidth float64
    private var viewBoxHeight float64

    private init() { }

    private func Parse(root XElement) VectorAsset {
        RequireName(root, "svg")
        ValidateNamespace(root)
        CollectDefinitions(root)
        ParseViewBox(root)
        let rootViewport = SvgViewport(viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight)
        let rootStyle = ResolveStyle(root, SvgStyle(), rootViewport)
        let rootNode = ParsedSvgNode{
            Transform: ParseTransform(string?(root.Attribute("transform")), root),
            Opacity: rootStyle.LocalOpacity,
            LocalColor: rootStyle.LocalColor,
            Index: 0,
        }
        nodes.Add(rootNode)
        if !rootStyle.DisplayNone {
            for child in root.Elements() {
                ParseChild(child, rootNode, rootStyle, rootViewport, 1)
            }
        }
        if let clip = rootStyle.ClipPath {
            ApplyClip(rootNode, clip, root, rootViewport, rootStyle.FontSize)
        }
        if nodes.Count > MaxNodes {
            throw Fail(root, "SVG complexity limit exceeded")
        }
        return BuildAsset()
    }

    private func CollectDefinitions(root XElement) {
        for element in root.DescendantsAndSelf() {
            ValidateNamespace(element)
            let name = LocalName(element)
            if let id = string?(element.Attribute("id")) {
                if id.Length == 0 || definitions.ContainsKey(id) {
                    throw Fail(element, "duplicate or empty id")
                }
                if definitions.Count >= MaxDefinitions {
                    throw Fail(element, "definition count exceeds $MaxDefinitions")
                }
                definitions.Add(id, element)
                if name is "linearGradient" or "radialGradient" {
                    gradients.Add(id, element)
                } else if name == "clipPath" {
                    clips.Add(id, element)
                }
            }
            if name is "style" or "script" or "filter" or "mask" or "foreignObject" or "image" or "pattern" {
                throw Fail(element, "SVG element '$name' is outside the supported subset")
            }
            if name is "animateMotion" or "animateColor" or "set" or "mpath" {
                throw Fail(element, "SVG animation element '$name' is outside the controlled animation subset")
            }
            if IsAnimationElement(element) && (
                element.Parent == nil
                || LocalName(element.Parent!!) is not("g" or "path" or "rect" or "circle" or "ellipse" or "line" or "polyline" or "polygon")
                || element.Ancestors().Any((ancestor XElement) ->
                    LocalName(ancestor) is "defs" or "clipPath" or "linearGradient" or "radialGradient" or "stop")
            ) {
                throw Fail(element, "SVG animation element '$name' is not attached to a renderable node")
            }
            for attribute in element.Attributes() {
                let attrName = attribute.Name.LocalName
                if attrName.StartsWith("on", StringComparison.OrdinalIgnoreCase)
                    || (attrName is "filter" or "mask" or "externalResourcesRequired") {
                    throw Fail(element, "SVG attribute '$attrName' is outside the supported subset")
                }
                if attrName is "href" or "xlink:href" {
                    let value = attribute.Value.Trim()
                    if !value.StartsWith("#", StringComparison.Ordinal) || value.Length == 1 {
                        throw Fail(element, "external SVG references are not allowed")
                    }
                }
            }
        }
    }

    private func ParseViewBox(root XElement) {
        if let viewBox = string?(root.Attribute("viewBox")) {
            let values = ParseNumberList(viewBox, root, "viewBox")
            if values.Count != 4 || values[2] <= 0.0 || values[3] <= 0.0 {
                throw Fail(root, "viewBox must contain four positive finite values")
            }
            viewBoxX = values[0]
            viewBoxY = values[1]
            viewBoxWidth = values[2]
            viewBoxHeight = values[3]
            return
        }
        viewBoxX = 0.0
        viewBoxY = 0.0
        viewBoxWidth = ParseLength(string?(root.Attribute("width")) ?? "0", 0.0, 16.0, root, "width")
        viewBoxHeight = ParseLength(string?(root.Attribute("height")) ?? "0", 0.0, 16.0, root, "height")
        if viewBoxWidth <= 0.0 || viewBoxHeight <= 0.0 {
            throw Fail(root, "root SVG requires a positive viewBox or width and height")
        }
    }

    private func ParseChild(
        element XElement, parent ParsedSvgNode, inherited SvgStyle, viewport SvgViewport, depth int32
    ) {
        let name = LocalName(element)
        if name is "defs" or "symbol" or "title" or "desc" or "metadata" { return }
        if depth >= MaxRenderDepth {
            throw Fail(element, "node depth exceeds renderer limit $MaxRenderDepth")
        }
        if name == "svg" {
            ParseViewportContainer(element, element, parent, inherited, viewport, depth, nil, nil)
            return
        }
        if name == "use" {
            ParseUse(element, parent, inherited, viewport, depth)
            return
        }
        if name == "text" {
            ParseTextNode(element, parent, inherited, viewport, depth)
            return
        }
        if name == "g" {
            let style = ResolveStyle(element, inherited, viewport)
            if style.DisplayNone { return }
            let group = AddNode(parent, ParseTransform(string?(element.Attribute("transform")), element),
                style.LocalOpacity, style.LocalColor, element)
            for child in element.Elements() {
                if IsAnimationElement(child) { ParseAnimation(child, group, viewport, style.FontSize) }
                else { ParseChild(child, group, style, viewport, depth + 1) }
            }
            if let clip = style.ClipPath {
                ApplyClip(group, clip, element, viewport, style.FontSize)
            }
            return
        }
        if name is "path" or "rect" or "circle" or "ellipse" or "line" or "polyline" or "polygon" {
            let style = ResolveStyle(element, inherited, viewport)
            if style.DisplayNone { return }
            let path = ParseGeometry(element, viewport, style.FontSize, allowEmpty: true)
            var hasAnimation = false
            for child in element.Elements() {
                if IsAnimationElement(child) { hasAnimation = true }
                else if LocalName(child) is "title" or "desc" or "metadata" { continue }
                else { throw Fail(child, "SVG shape child '${LocalName(child)}' is not supported") }
            }
            if path.IsEmpty && !hasAnimation { return }
            let node = AddNode(parent, ParseTransform(string?(element.Attribute("transform")), element),
                style.LocalOpacity, style.LocalColor, element)
            if !path.IsEmpty {
                BuildShape(element, node, path, style, viewport)
            }
            if let clip = style.ClipPath {
                ApplyClip(node, clip, element, viewport, style.FontSize)
            }
            if hasAnimation {
                for child in element.Elements() {
                    if IsAnimationElement(child) { ParseAnimation(child, node, viewport, style.FontSize) }
                }
            }
            return
        }
        throw Fail(element, "SVG element '$name' is outside the supported subset")
    }

    private func ParseUse(
        element XElement, parent ParsedSvgNode, inherited SvgStyle, viewport SvgViewport, depth int32
    ) {
        let style = ResolveStyle(element, inherited, viewport)
        if style.DisplayNone { return }
        guard let href = GetHref(element) else { return }
        if !definitions.TryGetValue(href, out var target) {
            throw Fail(element, "use reference '#$href' was not found")
        }
        let targetName = LocalName(target)
        if targetName is "defs" or "clipPath" or "linearGradient" or "radialGradient" or "stop" {
            throw Fail(element, "use reference '#$href' targets non-renderable element '$targetName'")
        }
        if !activeUseIds.Add(href) {
            throw Fail(element, "use reference '#$href' forms a cycle")
        }
        try {
            let x = ParseLength(string?(element.Attribute("x")) ?? "0", viewport.Width, style.FontSize, element, "x")
            let y = ParseLength(string?(element.Attribute("y")) ?? "0", viewport.Height, style.FontSize, element, "y")
            let baseTransform = ParseTransform(string?(element.Attribute("transform")), element)
            if targetName is "symbol" or "svg" {
                let wrapper = AddNode(parent, baseTransform, style.LocalOpacity, style.LocalColor, element)
                let childStyle = style.CloneForChild()
                ParseViewportContainer(target, element, wrapper, childStyle, viewport, depth + 1, x, y)
                if let clip = style.ClipPath { ApplyClip(wrapper, clip, element, viewport, style.FontSize) }
            } else {
                let combined = (x != 0.0 || y != 0.0) ? baseTransform * SvgMatrix.Translate(x, y) : baseTransform
                let wrapper = AddNode(parent, combined, style.LocalOpacity, style.LocalColor, element)
                let childStyle = style.CloneForChild()
                ParseChild(target, wrapper, childStyle, viewport, depth + 1)
                if let clip = style.ClipPath { ApplyClip(wrapper, clip, element, viewport, style.FontSize) }
            }
        } finally {
            let _ = activeUseIds.Remove(href)
        }
    }

    private func ParseViewportContainer(
        target XElement, placement XElement, parent ParsedSvgNode, inherited SvgStyle,
        parentViewport SvgViewport, depth int32, overrideX float64?, overrideY float64?
    ) {
        let style = ResolveStyle(target, inherited, parentViewport)
        if style.DisplayNone { return }
        let x = overrideX ?? ParseLength(string?(placement.Attribute("x")) ?? "0", parentViewport.Width, style.FontSize, placement, "x")
        let y = overrideY ?? ParseLength(string?(placement.Attribute("y")) ?? "0", parentViewport.Height, style.FontSize, placement, "y")
        let widthAttr = string?(placement.Attribute("width")) ?? string?(target.Attribute("width")) ?? "100%"
        let heightAttr = string?(placement.Attribute("height")) ?? string?(target.Attribute("height")) ?? "100%"
        let width = ParseLength(widthAttr, parentViewport.Width, style.FontSize, placement, "width")
        let height = ParseLength(heightAttr, parentViewport.Height, style.FontSize, placement, "height")
        if width < 0.0 || height < 0.0 {
            throw Fail(placement, "viewport width and height cannot be negative")
        }
        if width == 0.0 || height == 0.0 { return }

        var childViewport = SvgViewport(0.0, 0.0, width, height)
        var vpMatrix = SvgMatrix.Translate(x, y)
        var clipMinX = 0.0
        var clipMinY = 0.0
        var clipW = width
        var clipH = height
        if let vbText = string?(target.Attribute("viewBox")) {
            let vb = ParseNumberList(vbText, target, "viewBox")
            if vb.Count != 4 || vb[2] < 0.0 || vb[3] < 0.0 {
                throw Fail(target, "viewBox must contain four finite non-negative extent values")
            }
            if vb[2] == 0.0 || vb[3] == 0.0 { return }
            childViewport = SvgViewport(vb[0], vb[1], vb[2], vb[3])
            let par = string?(target.Attribute("preserveAspectRatio")) ?? "xMidYMid meet"
            vpMatrix = ComputeSvgViewportTransform(x, y, width, height, vb[0], vb[1], vb[2], vb[3], par, target)
            // Compute clip rect in child user space when overflow is hidden
            let invSx = vpMatrix.A != 0.0 ? 1.0 / vpMatrix.A : 0.0
            let invSy = vpMatrix.D != 0.0 ? 1.0 / vpMatrix.D : 0.0
            clipMinX = (x - vpMatrix.E) * invSx
            clipMinY = (y - vpMatrix.F) * invSy
            clipW = width * invSx
            clipH = height * invSy
        }
        let authoredTransform = Object.ReferenceEquals(target, placement)
            ? ParseTransform(string?(target.Attribute("transform")), target) : SvgMatrix.Identity
        let group = AddNode(parent, authoredTransform * vpMatrix, style.LocalOpacity, style.LocalColor, target)
        if !style.OverflowVisible && clipW > 0.0 && clipH > 0.0 {
            let clipPath = MakeRectPath(clipMinX, clipMinY, clipW, clipH)
            ReserveCurves(clipPath)
            group.ClipPath = clipPath
            group.ClipRule = FillRule.NonZero
        }
        for child in target.Elements() {
            ParseChild(child, group, style, childViewport, depth + 1)
        }
        if let clip = style.ClipPath {
            ApplyClip(group, clip, target, childViewport, style.FontSize)
        }
    }

    private func AddNode(
        parent ParsedSvgNode, transform SvgMatrix, opacity float64, localColor Color?, element XElement
    ) ParsedSvgNode {
        if nodes.Count >= MaxNodes {
            throw Fail(element, "node count exceeds $MaxNodes")
        }
        let node = ParsedSvgNode{
            Transform: transform,
            Opacity: opacity,
            LocalColor: localColor,
            Index: nodes.Count,
        }
        nodes.Add(node)
        parent.Children.Add(node)
        return node
    }

    private func BuildAsset() VectorAsset {
        let ordered = OrderNodes()
        let hasAnimation = animationTracks.Count > 0
        var animationNodes []?VectorAnimationNode
        if hasAnimation {
            let arr = [ordered.Count]VectorAnimationNode
            for i in 0 ... ordered.Count {
                let node = ordered[i]
                var paintIndex = VectorAnimationFlags.MissingIndex
                var strokeIndex = VectorAnimationFlags.MissingIndex
                if let fill = node.Fill {
                    paintIndex = AddAnimationPaint(fill, node.FillTrack)
                }
                if let stroke = node.Stroke {
                    strokeIndex = AddAnimationStroke(stroke, node.StrokeColorTrack, node.StrokePropTrack)
                }
                arr[i] = VectorAnimationNode(paintIndex, strokeIndex,
                    node.TransformTrack, node.OpacityTrack, node.MorphTrack)
            }
            animationNodes = arr
        }
        let roots = []VectorNode{ BuildVectorNode(nodes[0]) }
        if !hasAnimation {
            return VectorAsset(viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight, roots, trustedNormalized: true)
        }
        let animation = VectorAssetAnimation(
            animationNodes!!,
            animationPaints.ToArray(),
            animationStrokes.ToArray(),
            animationTracks.ToArray(),
            animationKeyframes.ToArray(),
            morphCurves.ToArray(),
            animationDashes.ToArray()
        )
        return VectorAsset(viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight, roots, animation, trustedNormalized: true)
    }

    private func OrderNodes() List[ParsedSvgNode] {
        let ordered = List[ParsedSvgNode](nodes.Count)
        let pending = Queue[ParsedSvgNode](nodes.Count)
        pending.Enqueue(nodes[0])
        while pending.Count > 0 {
            let node = pending.Dequeue()
            node.Index = ordered.Count
            ordered.Add(node)
            for i in 0 ... node.Children.Count {
                pending.Enqueue(node.Children[i])
            }
        }
        if ordered.Count != nodes.Count {
            throw SvgParseException("SVG node tree is disconnected")
        }
        return ordered
    }

    private func BuildVectorNode(node ParsedSvgNode) VectorNode {
        let childCount = node.Children.Count
        let children = childCount == 0 ? Array.Empty[VectorNode]() : [childCount]VectorNode
        for i in 0 ... childCount {
            children[i] = BuildVectorNode(node.Children[i])
        }
        let transform = node.Transform.IsIdentity ? Transform{} : VectorAssetAnimation.MatrixTransform(
            F32(node.Transform.A), F32(node.Transform.C),
            F32(node.Transform.B), F32(node.Transform.D),
            F32(node.Transform.E), F32(node.Transform.F)
        )
        let style = VectorNodeStyle{
            Key: "node-${node.Index}",
            Fill: node.Fill,
            Stroke: node.Stroke,
            Transform: transform,
            Opacity: node.Opacity,
            ClipPath: node.ClipPath?.ToVectorPath(0.0, 0.0, viewBoxWidth, viewBoxHeight) ?? VectorPath.Empty,
            FillRule: node.FillRule,
            ClipPathFillRule: node.ClipRule,
        }
        let path = node.PathData?.ToVectorPath(0.0, 0.0, viewBoxWidth, viewBoxHeight) ?? VectorPath.Empty
        return VectorNode(path, style, children, node.LocalColor, node.Text, trustedChildren: true)
    }

    private func AddAnimationPaint(paint Paint, trackIndex uint32) uint32 {
        if animationPaints.Count >= MaxPaints {
            throw SvgParseException("paint count exceeds $MaxPaints")
        }
        let kind = if paint.Gradient is VectorLinearGradient { VectorPaintKind.LinearGradient }
            else if paint.Gradient is VectorRadialGradient { VectorPaintKind.RadialGradient }
            else { VectorPaintKind.Solid }
        let idx = animationPaints.Count
        animationPaints.Add(VectorAnimationPaint(kind, trackIndex))
        return uint32(idx)
    }

    private func AddAnimationStroke(stroke Stroke, colorTrack uint32, propTrack uint32) uint32 {
        if animationStrokes.Count >= MaxStrokes {
            throw SvgParseException("stroke count exceeds $MaxStrokes")
        }
        let dashStart = animationDashes.Count
        let dashCount = stroke.Dashes?.Count ?? 0
        if let dashes = stroke.Dashes {
            for i in 0 ... dashCount {
                animationDashes.Add(F32(dashes[i]))
            }
        }
        let idx = animationStrokes.Count
        animationStrokes.Add(VectorAnimationStroke(
            F32(stroke.Width), F32(stroke.MiterLimit), stroke.Cap, stroke.Join,
            F32(stroke.DashOffset), AddAnimationPaint(stroke.Paint, colorTrack),
            propTrack, uint32(dashStart), uint32(dashCount)
        ))
        return uint32(idx)
    }

    private func ReserveCurves(path SvgPathData) {
        let count = path.CurveCount
        if count > MaxCurves - reservedCurveCount {
            throw SvgParseException("curve count exceeds $MaxCurves")
        }
        reservedCurveCount += count
    }

    shared {
        private const MaxInputBytes int32 = 16 * 1024 * 1024
        private const MaxXmlCharacters int32 = 32 * 1024 * 1024
        private const MaxNodes int32 = 65536
        private const MaxDefinitions int32 = 65536
        private const MaxGradientHops int32 = 256
        private const MaxDashEntries int32 = 1024
        private const MaxTotalDashEntries int32 = 262144
        private const MaxCurves int32 = 262144
        private const MaxPaints int32 = 65536
        private const MaxStrokes int32 = 65536
        private const MaxRenderDepth int32 = 1024
        private const MaxAnimationTracks int32 = 65536
        private const MaxAnimationKeyframes int32 = 262144
        private const MaxMorphCurves int32 = 262144
        private const EllipseControlRatio float64 = 0.5522847498307936

        internal func LoadFile(path string) VectorAsset {
            if string.IsNullOrWhiteSpace(path) { throw SvgParseException("input path is empty") }
            try {
                using let stream = File.OpenRead(path)
                return LoadStream(stream, path)
            } catch (exception Exception) when exception is IOException || exception is UnauthorizedAccessException
                || exception is ArgumentException || exception is NotSupportedException || exception is SecurityException {
                throw SvgParseException("cannot read '$path': ${exception.Message}", exception)
            }
        }

        internal func ParseText(text string?) VectorAsset {
            if text == nil { throw SvgParseException("input text is null") }
            if Encoding.UTF8.GetByteCount(text) > MaxInputBytes {
                throw SvgParseException("input exceeds $MaxInputBytes bytes")
            }
            try {
                using let depthSource = StringReader(text)
                using let depthReader = XmlReader.Create(depthSource, CreateXmlSettings(), "<string>")
                ValidateDepth(depthReader)
                using let source = StringReader(text)
                using let reader = XmlReader.Create(source, CreateXmlSettings(), "<string>")
                return ParseDocument(reader, "<string>")
            } catch (SvgParseException) {
                rethrow
            } catch (exception Exception) {
                throw SvgParseException(exception.Message, exception)
            }
        }

        internal func LoadStream(stream Stream?, sourceName string) VectorAsset {
            var sourceName = sourceName
            if stream == nil { throw SvgParseException("input stream is null") }
            if string.IsNullOrWhiteSpace(sourceName) { sourceName = "<stream>" }
            try {
                return ParseBytes(BoundedInput.ReadAll(stream, MaxInputBytes, "SVG input"), sourceName)
            } catch (SvgParseException) {
                rethrow
            } catch (exception Exception) when exception is IOException || exception is InvalidDataException
                || exception is UnauthorizedAccessException || exception is ObjectDisposedException
                || exception is NotSupportedException {
                throw SvgParseException("cannot read '$sourceName': ${exception.Message}", exception)
            }
        }

        private func ParseBytes(bytes []uint8, sourceName string) VectorAsset {
            if bytes.Length > MaxInputBytes { throw SvgParseException("input exceeds $MaxInputBytes bytes") }
            try {
                using let stream = MemoryStream(bytes, writable: false)
                using let depthReader = XmlReader.Create(stream, CreateXmlSettings(), sourceName)
                ValidateDepth(depthReader)
                stream.Position = 0
                using let reader = XmlReader.Create(stream, CreateXmlSettings(), sourceName)
                return ParseDocument(reader, sourceName)
            } catch (SvgParseException) {
                rethrow
            } catch (exception Exception) {
                throw SvgParseException(exception.Message, exception)
            }
        }

        private func ParseDocument(reader XmlReader, sourceName string) VectorAsset {
            try {
                let document = XDocument.Load(reader, LoadOptions.SetLineInfo)
                let root = document.Root ?? throw SvgParseException("document has no root element")
                return SvgParser().Parse(root)
            } catch (SvgParseException) {
                rethrow
            } catch (exception XmlException) {
                throw SvgParseException("XML line ${exception.LineNumber}, column ${exception.LinePosition}: ${exception.Message}", exception)
            } catch (exception Exception) {
                throw SvgParseException("$sourceName: ${exception.Message}", exception)
            }
        }

        private func ValidateDepth(reader XmlReader) {
            while reader.Read() {
                if reader.NodeType == XmlNodeType.Element && reader.Depth >= MaxRenderDepth {
                    let info = cast[IXmlLineInfo](reader)
                    throw SvgParseException("line ${info.LineNumber}, column ${info.LinePosition}: node depth exceeds renderer limit $MaxRenderDepth")
                }
            }
        }

        private func CreateXmlSettings() XmlReaderSettings -> XmlReaderSettings{
            DtdProcessing: DtdProcessing.Prohibit,
            XmlResolver: nil,
            MaxCharactersInDocument: MaxXmlCharacters,
            MaxCharactersFromEntities: 0,
            IgnoreComments: true,
            IgnoreWhitespace: false,
        }

        private func LocalName(element XElement) string -> element.Name.LocalName

        private func RequireName(element XElement, name string) {
            if !LocalName(element).Equals(name, StringComparison.Ordinal) {
                throw Fail(element, "root must be '$name'")
            }
        }

        private func ValidateNamespace(element XElement) {
            if element.Name.Namespace != XNamespace.None && element.Name.Namespace != "http://www.w3.org/2000/svg" {
                throw Fail(element, "only the SVG namespace is supported")
            }
        }

        private func F32(value float64) float32 {
            let result = float32(value)
            if !Single.IsFinite(result) { throw SvgParseException("SVG value is outside the supported range") }
            return result
        }

        internal func Fail(element XElement, message string) SvgParseException -> FailInfo(cast[IXmlLineInfo](element), message)

        internal func FailInfo(info IXmlLineInfo?, message string) SvgParseException ->
            if info != nil && info.HasLineInfo() {
                SvgParseException("line ${info.LineNumber}, column ${info.LinePosition}: $message")
            } else {
                SvgParseException(message)
            }
    }
}
