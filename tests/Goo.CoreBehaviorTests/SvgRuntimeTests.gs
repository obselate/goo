package Goo.CoreBehaviorTests

import Goo
import System
import System.Collections.Generic
import System.IO
import System.Linq
import System.Reflection
import System.Text
import Xunit

class SvgRuntimeTests {
    @Theory
    @InlineData("M2 3 l10 0 v10 h-10 z")
    @InlineData("M2 3 C4 8 8 4 12 13 S20 20 22 13 Q20 3 12 3 T2 3 Z")
    @InlineData("M2 3 A8 5 30 0 1 12 13 M4 5 L8 9")
    func RawPathMatchesSvgDocumentPath(data string) {
        let path = VectorPath.Parse(data, ElementRect{X: 2, Y: 3, Width: 20, Height: 20})
        let asset = SvgSource.Parse("<svg viewBox='2 3 20 20'><path d='$data'/></svg>").Asset
        let actual = VectorAsset(2.0, 3.0, 20.0, 20.0, []VectorNode{VectorNode(path)}).PathForNode(0)
        Assert.Equal(asset.PathForNode(1), actual)
        Assert.Equal(2.0, path.ViewBoxX)
        Assert.Equal(3.0, path.ViewBoxY)
        Assert.Equal(20.0, path.ViewBoxWidth)
        Assert.Equal(20.0, path.ViewBoxHeight)
    }

    @Theory
    @InlineData("M0 0 L", "character position 6")
    @InlineData("M0 0 X1 1", "character position 6")
    @InlineData("", "character position 0")
    @InlineData("M0 0 L1e 1", "character position 8")
    @InlineData("M0 0 L1e300 1", "character position 11")
    func RawPathReportsCharacterPosition(data string, position string) {
        let error = Assert.Throws[SvgParseException](
            () -> VectorPath.Parse(data, ElementRect{Width: 20, Height: 20})
        )
        Assert.Contains(position, error.Message)
    }

    @Fact
    func AuthoredAssetsSnapshotChildAndRootArrays() {
        Assert.Equal(float64(1.0), default(VectorNodeStyle).Opacity)
        Assert.Equal(float64(1.0), default(VectorNodeStyle).Transform.Scale)
        let path = VectorPath.Parse("M 0 0 L 20 0 L 20 10 Z", 20.0, 10.0)
        let paint = Paint(Color.Rgb(18, 52, 86))
        let children = []VectorNode{VectorNode(path, VectorNodeStyle{Fill: paint}, System.Array.Empty[VectorNode]())}
        let group = VectorNode(children)
        let roots = []VectorNode{group}
        let asset = VectorAsset(0.0, 0.0, 20.0, 10.0, roots)
        children[0] = VectorNode(VectorPath.Empty)
        roots[0] = VectorNode(VectorPath.Empty)
        Assert.Equal(path, group.Children[0].Path)
        Assert.Equal(2, asset.NodeCount)
        Assert.Equal(paint, asset.Nodes[0].Children[0].Fill)
        Assert.Throws[NotSupportedException](() -> (cast[IList[VectorNode]](asset.Nodes)).Clear())
    }

    @Fact
    func ParseProducesVectorAsset() {
        let asset = SvgSource.Parse(BasicSvg).Asset
        Assert.Equal(20.0, asset.ViewBoxWidth)
        Assert.Equal(10.0, asset.ViewBoxHeight)
        Assert.Equal(2, asset.NodeCount)
        Assert.Equal(1, asset.ContourCount)
        Assert.Equal(3, asset.CurveCount)
        Assert.Equal(1, asset.PaintCount)
    }

    @Theory
    @InlineData("rotate(90)", int32(90), int32(0), int32(0))
    @InlineData("rotate(90 10 20)", int32(90), int32(30), int32(10))
    @InlineData("skewX(30)", int32(0), int32(0), int32(0))
    @InlineData("skewY(30)", int32(30), int32(0), int32(0))
    @InlineData("matrix(1 2 3 4 5 6)", 63.4349488, int32(5), int32(6))
    func SvgTransformsUseSvgCoefficientOrder(source string, rotation float64, translateX float64, translateY float64) {
        let asset = SvgSource.Parse("<svg viewBox=\"0 0 100 100\"><path transform=\"$source\" d=\"M0 0 L1 1\"/></svg>").Asset
        let transform = asset.Nodes[0].Children[0].Transform
        Assert.Equal(rotation, transform.Rotate, 4)
        Assert.Equal(translateX, transform.TranslateX.Magnitude, 4)
        Assert.Equal(translateY, transform.TranslateY.Magnitude, 4)
    }

    @Theory
    @InlineData("translate(30 0)")
    @InlineData("translate(7 9) scale(2 3)")
    @InlineData("rotate(90 10 20)")
    func SvgRootTransformMatchesGroup(source string) {
        let root = SvgSource.Parse("<svg viewBox='2 3 20 10' transform='$source'><rect width='4' height='2'/></svg>").Asset
        let group = SvgSource.Parse("<svg viewBox='2 3 20 10'><g transform='$source'><rect width='4' height='2'/></g></svg>").Asset
        Assert.Equal(group.Nodes[0].Children[0].Transform, root.Nodes[0].Transform)
        Assert.Equal(group.PathForNode(2), root.PathForNode(1))
    }

    @Theory
    @InlineData(true, false)
    @InlineData(true, true)
    @InlineData(false, false)
    func StreamLoadMatchesTextAndLeavesCallerStreamOpen(seekable bool, growing bool) {
        let bytes = Encoding.UTF8.GetBytes(BasicSvg)
        using let stream = ReportedLengthStream(bytes, seekable, if growing { 1L } else { int64(bytes.Length) })
        let fromStream = SvgSource.Load(stream).Asset
        let fromText = SvgSource.Parse(BasicSvg).Asset
        Assert.Equal(fromText.NodeCount, fromStream.NodeCount)
        Assert.Equal(fromText.ContourCount, fromStream.ContourCount)
        Assert.Equal(fromText.CurveCount, fromStream.CurveCount)
        Assert.Equal(fromText.PaintCount, fromStream.PaintCount)
        Assert.True(stream.CanRead)
    }

    @Theory
    @InlineData(true, int64(16777217), int32(0))
    @InlineData(true, int64(1), int32(16777217))
    @InlineData(false, int64(0), int32(16777217))
    func StreamLoadRejectsOversizedKnownGrowingAndForwardOnlyInput(seekable bool, length int64, readBytes int32) {
        let bytes = if readBytes == 0 { Encoding.UTF8.GetBytes(BasicSvg) } else { [readBytes]uint8 }
        using let stream = ReportedLengthStream(bytes, seekable, length)
        let error = Assert.Throws[SvgParseException](() -> SvgSource.Load(stream))
        Assert.Contains("SVG input exceeds 16777216 bytes", error.Message)
        Assert.Equal(int64(readBytes), stream.Position)
        Assert.True(stream.CanRead)
    }

    private class ReportedLengthStream(bytes []uint8, seekable bool, length int64) : MemoryStream(bytes) {
        override prop CanSeek bool -> seekable

        override prop Length int64 -> length
    }

    @Fact
    func FileLoadMatchesText() {
        let path = Path.Combine(Path.GetTempPath(), "goo-svg-${Guid.NewGuid():N}.svg")
        try {
            File.WriteAllText(path, BasicSvg, UTF8Encoding(false))
            let fromFile = SvgSource.Load(path).Asset
            let fromText = SvgSource.Parse(BasicSvg).Asset
            Assert.Equal(fromText.NodeCount, fromFile.NodeCount)
            Assert.Equal(fromText.CurveCount, fromFile.CurveCount)
        } finally {
            File.Delete(path)
        }
    }

    @Fact
    func AnimatedColorsRetainPaintOpacityFromTransparentStaticColors() {
        let asset = SvgSource.Parse(
            "<svg viewBox='0 0 10 10'>" +
                "<rect width='10' height='10' fill='transparent' fill-opacity='0.2'" +
                " stroke='transparent' stroke-opacity='0.3'>" +
                "<animate attributeName='fill' values='red;blue' dur='1s' fill='freeze'/>" +
                "<animate attributeName='stroke' values='red;blue' dur='1s' fill='freeze'/>" +
                "</rect></svg>"
        ).Asset
        let flags = BindingFlags.Instance | BindingFlags.NonPublic
        let animation = typeof(VectorAsset).GetField("animation", flags)!!.GetValue(asset)!!
        let frames = cast[Array](animation.GetType().GetField("Keyframes", flags)!!.GetValue(animation)!!)
        Assert.Equal(4, frames.Length)
        for var index = 0; index < frames.Length; index++ {
            let frame = frames.GetValue(index)!!
            let alpha = float32(frame.GetType().GetField("D", flags)!!.GetValue(frame)!!)
            Assert.Equal(
                if index < 2 {
                    0.2f
                } else {
                    0.3f
                },
                alpha,
                6
            )
        }
    }

    @Theory
    @InlineData(int32(4097), int32(1), false)
    @InlineData(int32(2049), int32(2), false)
    @InlineData(int32(4096), int32(1), true)
    func ExpandedAnimationBudgetIsReservedAcrossTracks(values int32, tracks int32, accepted bool) {
        let animation = "<animate attributeName=\"opacity\" values=\"${string.Join(';', Enumerable.Repeat('0', values))}\" dur=\"1s\" repeatCount=\"64\" fill=\"freeze\"/>"
        let source = StringBuilder("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 10 10\">")
        for var index = 0; index < tracks; index++ {
            source.Append("<rect width=\"1\" height=\"1\">$animation</rect>")
        }
        source.Append("</svg>")
        if accepted {
            Assert.NotNull(SvgSource.Parse(source.ToString()))
        } else {
            let exception = Assert.Throws[SvgParseException](() -> SvgSource.Parse(source.ToString()))
            Assert.Contains("animation track limit", exception.Message)
            Assert.StartsWith("line 1, column", exception.Message)
        }
    }

    @Fact
    func CubicSubdivisionDoesNotTrustItsMidpoint() {
        const source = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 100 100\"><path d=\"M0 0 C0 100 100 -100 100 0\"/></svg>"
        let asset = SvgSource.Parse(source).Asset
        Assert.True(asset.CurveCount > 1)
    }

    @Theory
    @InlineData("<rect width='10' height='10' transform='translate(30 0)'/>", int32(40))
    @InlineData(
        "<g transform='translate(20 0)'><rect width='10' height='10' transform='translate(30 0)'/></g>",
        int32(60)
    )
    @InlineData("<g transform='scale(2)'><rect width='10' height='10' transform='translate(30 0)'/></g>", int32(70))
    func ClipsComposeTransformsAndInheritRules(content string, minX float64) {
        let asset = SvgSource.Parse(
            "<svg viewBox='0 0 100 100'><defs><clipPath id='c' transform='translate(10 0)' clip-rule='evenodd'>$content</clipPath></defs><rect width='100' height='100' clip-path='url(#c)'/></svg>"
        ).Asset
        let node = asset.NodeAt(1)
        let geometryType = typeof(VectorAsset).Assembly.GetType("Goo.PathGeometry")!!
        let geometry = geometryType.GetMethod("For", BindingFlags.Static | BindingFlags.NonPublic)!!.Invoke(
            nil,
            []object? {node.ClipPath, 1.0F}
        )!!
        let actualMinX = float32(
            geometryType.GetField("MinX", BindingFlags.Instance | BindingFlags.NonPublic)!!.GetValue(geometry)!!
        )
        Assert.Equal(minX, actualMinX, 4)
        Assert.Equal(FillRule.EvenOdd, node.ClipPathFillRule)
    }

    @Fact
    func RootAndNestedGroupClipsStayInTheirOwnCoordinateSpaces() {
        let asset = SvgSource.Parse(
            "<svg viewBox='0 0 100 100' clip-path='url(#outer)'>" +
                "<defs><clipPath id='outer'><rect width='30' height='30'/></clipPath>" +
                "<clipPath id='inner'><rect width='10' height='10'/></clipPath></defs>" +
                "<g clip-path='url(#outer)'><g transform='translate(20 0)' clip-path='url(#inner)'>" +
                "<rect width='20' height='20' transform='translate(5 0)'/></g></g></svg>"
        ).Asset
        let geometryType = typeof(VectorAsset).Assembly.GetType("Goo.PathGeometry")!!
        let geometryFor = geometryType.GetMethod("For", BindingFlags.Static | BindingFlags.NonPublic)!!
        let contains = geometryType.GetMethod("Contains", BindingFlags.Instance | BindingFlags.NonPublic)!!
        let points = [](X float32, Expected bool){(X: 25f, Expected: true), (X: 35f, Expected: false)}
        let childClip = geometryFor.Invoke(nil, []object? {asset.NodeAt(3).ClipPath, 1.0F})!!
        Assert.Equal(
            0,
            geometryType.GetField("QuadraticCount", BindingFlags.Instance | BindingFlags.NonPublic)!!.GetValue(
                childClip
            )
        )
        for point in points {
            var inside = true
            var x = point.Item1
            for var index = 0; index < 3; index++ {
                let node = asset.NodeAt(index)
                x -= float32(node.Transform.TranslateX.Magnitude)
                let geometry = geometryFor.Invoke(nil, []object? {node.ClipPath, 1.0F})!!
                inside &= bool(contains.Invoke(geometry, []object? {x, 5f, node.ClipPathFillRule})!!)
            }
            Assert.Equal(point.Item2, inside)
        }
    }

    @Fact
    func ClipRuleOverridesStillRejectMixedRules() {
        const source = "<svg viewBox='0 0 100 100'><defs><clipPath id='c' clip-rule='evenodd'><g><rect width='10' height='10'/><rect width='10' height='10' clip-rule='nonzero'/></g></clipPath></defs><rect width='100' height='100' clip-path='url(#c)'/></svg>"
        let error = Assert.Throws[SvgParseException](() -> SvgSource.Parse(source))
        Assert.Contains("cannot mix fill rules", error.Message)
    }

    @Fact
    func DtdAndExternalEntitiesAreRejected() {
        const source = "<!DOCTYPE svg [<!ENTITY external SYSTEM \"file:///etc/passwd\">]><svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 1 1\"><path d=\"M0 0 L1 1\" fill=\"&external;\"/></svg>"
        let exception = Assert.Throws[SvgParseException](() -> SvgSource.Parse(source))
        Assert.Contains("DTD", exception.Message, StringComparison.OrdinalIgnoreCase)
    }

    @Theory
    @InlineData("opacity:0.8", 0.8)
    @InlineData("opacity:0.2;opacity:0.8", 0.8)
    func InlineOpacityOverridesPresentationOpacity(style string, expected float64) {
        let asset = SvgSource.Parse(
            "<svg viewBox=\"0 0 100 100\"><g opacity=\"0.5\"><g opacity=\"0.25\"><path opacity=\"0.5\" style=\"$style\" d=\"M0 0 L1 1\"/></g></g></svg>"
        ).Asset
        Assert.Equal(0.5, asset.NodeAt(1).Opacity, 6)
        Assert.Equal(0.25, asset.NodeAt(2).Opacity, 6)
        Assert.Equal(expected, asset.NodeAt(3).Opacity, 6)
    }

    @Fact
    func InvalidViewBoxIncludesDiagnostic() {
        const source = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 0 1\"/>"
        let exception = Assert.Throws[SvgParseException](() -> SvgSource.Parse(source))
        Assert.Contains("viewBox", exception.Message, StringComparison.Ordinal)
    }

    @Theory
    @InlineData(false)
    @InlineData(true)
    func DeepXmlIsRejectedBeforeBuildingDefinitions(fromStream bool) {
        let source = "<svg viewBox='0 0 10 10'><defs>" + string.Concat(Enumerable.Repeat("<g>", 50000)) + string.Concat(
            Enumerable.Repeat("</g>", 50000)
        ) +
            "</defs></svg>"
        using let stream = MemoryStream(Encoding.UTF8.GetBytes(source))
        let exception = Assert.Throws[SvgParseException](
            () -> if fromStream {
                SvgSource.Load(stream)
            } else {
                SvgSource.Parse(source)
            }
        )
        Assert.Contains("node depth exceeds renderer limit 1024", exception.Message)
        Assert.StartsWith("line 1, column", exception.Message)
    }

    @Theory
    @InlineData("s13-representative.svg", int32(5), int32(3), int32(137), int32(4), int32(2), int32(1))
    @InlineData("s13-animated.svg", int32(4), int32(2), int32(71), int32(4), int32(2), int32(0))
    @InlineData("s13-morph.svg", int32(2), int32(1), int32(3), int32(2), int32(1), int32(0))
    func RuntimeLoadsSamples(
        fileName string,
        nodes int32,
        contours int32,
        curves int32,
        paints int32,
        strokes int32,
        clips int32
    ) {
        let asset = SvgSource.Load(SamplePath(fileName)).Asset
        Assert.Equal(nodes, asset.NodeCount)
        Assert.Equal(contours, asset.ContourCount)
        Assert.Equal(curves, asset.CurveCount)
        Assert.Equal(paints, asset.PaintCount)
        Assert.Equal(strokes, asset.StrokeCount)
        Assert.Equal(clips, asset.ClipCount)
    }

    @Theory
    @InlineData("gradient", int32(256), true)
    @InlineData("gradient", int32(257), false)
    @InlineData("definition", int32(65536), true)
    @InlineData("definition", int32(65537), false)
    @InlineData("dash", int32(511), true)
    @InlineData("dash", int32(513), false)
    @InlineData("dash", int32(1024), true)
    @InlineData("dash", int32(1025), false)
    @InlineData("inherited", int32(127), true)
    @InlineData("inherited", int32(128), false)
    @InlineData("animation", int32(262144), true)
    @InlineData("animation", int32(262145), false)
    func SvgResourceBudgetsBoundDefinitionsAndInheritedValues(kind string, count int32, accepted bool) {
        let content = switch kind {
            case "gradient": "<defs>" + string.Concat(
                Enumerable.Range(0, count).Select(
                    (index int32) -> "<linearGradient id='g$index' href='#g${index + 1}'/>"
                )
            ) +
                "<linearGradient id='g$count'><stop offset='0' stop-color='red'/><stop offset='1' stop-color='blue'/></linearGradient></defs>" +
                "<path d='M0 0L1 1' fill='url(#g0)'/>"
            case "definition": "<defs>" + string.Concat(
                Enumerable.Range(0, count).Select((index int32) -> "<linearGradient id='g$index'/>")
            ) +
                "</defs>"
            case "dash": "<path d='M0 0L1 1' stroke='black' stroke-dasharray='${string.Join(' ', Enumerable.Repeat(1, count))}'/>"
            case "inherited": "<g stroke='black' stroke-dasharray='${string.Join(' ', Enumerable.Repeat(1, 1024))}'>" +
                string.Concat(Enumerable.Repeat("<path d='M0 0L1 1'/>", count)) + "</g>"
            default: "<path d='M0 0L1 1'><animate attributeName='opacity' values='${string.Join(';', Enumerable.Repeat(1, count))}' dur='1s' fill='freeze'/></path>"
        }
        let source = "<svg viewBox='0 0 10 10'>$content</svg>"
        if accepted {
            Assert.NotNull(SvgSource.Parse(source))
        } else {
            let exception = Assert.Throws[SvgParseException](() -> SvgSource.Parse(source))
            Assert.Contains(
                switch kind {
                    case "gradient": "gradient reference depth exceeds 256"
                    case "definition": "definition count exceeds 65536"
                    case "dash": "stroke-dasharray entry count exceeds 1024"
                    case "inherited": "dash entry count exceeds 262144"
                    default: "animation track limit exceeded"
                },
                exception.Message
            )
            Assert.StartsWith("line 1, column", exception.Message)
        }
    }

    @Fact
    func GradientInheritanceCycleIsRejected() {
        const source = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 10 10\"><defs><linearGradient id=\"a\" href=\"#b\"/><linearGradient id=\"b\" href=\"#a\"/></defs><path d=\"M0 0 L10 0 L10 10 Z\" fill=\"url(#a)\"/></svg>"
        Assert.Contains("cycle", Assert.Throws[SvgParseException](() -> SvgSource.Parse(source)).Message)
    }

    @Fact
    func ShapeStateDoesNotLeakOntoBorderOrBackgroundFields() {
        let fill = Color.Rgb(10, 20, 30)
        let stroke = Color.Rgb(40, 50, 60)
        let reconciler = Reconciler{ Res: Resolver{} }
        let shapeNode = reconciler.Mount(Shape{
            Path: VectorPath.Rect(20.0, 20.0),
            Fill: Paint(fill),
            Stroke: Stroke(stroke, 4.0),
        })
        let boxNode = reconciler.Mount(Container{
            BackgroundColor: fill,
            BorderWidth: 2,
            BorderColor: stroke,
        })
        Assert.Equal(fill, shapeNode.ShapeFillColor)
        Assert.Equal(4.0F, shapeNode.ShapeStrokeWidth.Value)
        Assert.Equal(stroke, shapeNode.ShapeStrokeColor)
        Assert.Equal(uint8(0), shapeNode.BackgroundColor.A)
        Assert.Equal(LengthUnit.Unset, shapeNode.BorderLeftWidth.Unit)
        Assert.Equal(uint8(0), shapeNode.BorderLeftColor.A)
        Assert.Equal(fill, boxNode.BackgroundColor)
        Assert.Equal(2.0F, boxNode.BorderLeftWidth.Value)
        Assert.Equal(stroke, boxNode.BorderLeftColor)
        Assert.Equal(uint8(0), boxNode.ShapeFillColor.A)
        Assert.Equal(LengthUnit.Unset, boxNode.ShapeStrokeWidth.Unit)
        Assert.Equal(uint8(0), boxNode.ShapeStrokeColor.A)
    }

    @Fact
    func PathRoundedConvertsCollinearQuadraticsOnParsedPath() {
        let path = VectorPath.Parse("M 0 0 Q 50 0 100 0 L 100 100 L 0 100 Z", ElementRect{ Width: 100, Height: 100 })
        let mapping = PathGeometry.Map(path, ContentFit.Fill, 0.0F, 0.0F, 100.0F, 100.0F)
        let rounded = PathRoundedCache.Shared.Resolve(path, mapping, 10.0)
        Assert.NotEqual(path, rounded)
        Assert.True(rounded.CommandCount > path.CommandCount)
        Assert.True(PathGeometry.For(rounded).HasClosedContour)
    }

    @Fact
    func SvgGradientSupportsMoreThanFourStops() {
        const source = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 10'><defs><linearGradient id='g'><stop offset='0' stop-color='#ff0000'/><stop offset='0.2' stop-color='#ffff00'/><stop offset='0.4' stop-color='#00ff00'/><stop offset='0.6' stop-color='#00ffff'/><stop offset='0.8' stop-color='#0000ff'/><stop offset='1' stop-color='#ff00ff'/></linearGradient></defs><path d='M0 0 L10 0 L10 10 Z' fill='url(#g)'/></svg>"
        let asset = SvgSource.Parse(source).Asset
        let gradient = Assert.IsType[VectorLinearGradient](asset.NodeAt(1).Fill?.Gradient)
        Assert.Equal(6, gradient.Stops.Count)
    }

    @Fact
    func VectorAnimationPlayerDrivesCustomKeyedTreeViaHandles() {
        let asset = SvgSource.Parse("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 10'><path d='M0 0 L10 10' stroke='red' opacity='1'><animate attributeName='opacity' from='1' to='0' dur='1s' fill='freeze'/></path></svg>").Asset
        let handles = VectorAssetRenderHandles(asset.NodeCount)
        let pump = MotionPump()
        let reconciler = Reconciler{ Res: Resolver{}, Pump: pump }
        let cell = CustomKeyedVectorCell(asset, handles)
        let root = reconciler.MountRoot(cell)
        try {
            pump.Sweep(0.0)
            pump.Sweep(0.5)
            let animated = handles.Nodes[1]?.AttachedNode()
            Assert.NotNull(animated)
            Assert.InRange(animated!!.Opacity, 0.45F, 0.55F)
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    func PathBandEncoderWarmRebuildAllocatesZeroBytes() {
        let owner = VectorPathNormalizedOwner(4, 1, 0.0, 0.0, 100.0, 100.0)
        let quadratics = []PathQuadratic{
            PathGeometry.Quadratic(0f, 0f, 50f, 0f, 100f, 0f),
            PathGeometry.Quadratic(100f, 0f, 100f, 50f, 100f, 100f),
            PathGeometry.Quadratic(100f, 100f, 50f, 100f, 0f, 100f),
            PathGeometry.Quadratic(0f, 100f, 0f, 50f, 0f, 0f)
        }
        let contours = []PathContour{ PathGeometry.Contour(0, 4, closed: true) }
        let path = VectorPath.CreateMutableNormalized(owner, 0.0, 0.0, 100.0, 100.0)
        Assert.True(path.UpdateNormalized(quadratics, 4, contours, 1))
        let encoding = PathBandEncoder.EnsureEncoded(path)!!
        let encodingId = encoding.EncodingId
        quadratics[0] = PathGeometry.Quadratic(0f, 0f, 51f, 0f, 100f, 0f)
        Assert.True(path.UpdateNormalized(quadratics, 4, contours, 1))
        let _ = PathBandEncoder.EnsureEncoded(path)
        GC.Collect()
        GC.WaitForPendingFinalizers()
        GC.Collect()
        let before = GC.GetAllocatedBytesForCurrentThread()
        for i in 2 ... 9 {
            quadratics[0] = PathGeometry.Quadratic(0f, 0f, float32(50 + i), 0f, 100f, 0f)
            if !path.UpdateNormalized(quadratics, 4, contours, 1) {
                throw InvalidOperationException("Warm update failed")
            }
            let updated = PathBandEncoder.EnsureEncoded(path)!!
            if !Object.ReferenceEquals(encoding, updated) || updated.EncodingId != encodingId
                || updated.GeometryRevision != path.GeometryRevision {
                throw InvalidOperationException("Warm encoding identity mismatch")
            }
        }
        let allocated = GC.GetAllocatedBytesForCurrentThread() - before
        Assert.Equal(0L, allocated)
    }

    @Fact
    func SvgBlobIntrinsicSizingPaddingHandleAndZeroRebuildColorChange() {
        let icon = SvgSource.Parse("<svg viewBox='0 0 24 12' fill='none' stroke='currentColor' stroke-width='2'><path d='M2 6 L22 6'/></svg>")
        let handle = ElementHandle()
        var clicked = 0
        let resolver = Resolver{}
        let rec = Reconciler{ Res: resolver }
        let root = rec.Mount(Container{
            Width: 200, Height: 200, AlignItems: AlignItems.Start, Color: Color.Hex(0x224488),
            Svg{ Source: icon, Key: "icon", Handle: handle, Padding: Edges(4), OnClick: () -> { clicked++ } },
            Svg{ Source: icon, Width: 48 },
        })
        try {
            Layout().Calculate(root, 200.0F, 200.0F)
            let v1 = root.Children[0]
            let v2 = root.Children[1]
            Assert.Equal("icon", v1.Key)
            Assert.Same(v1, handle.AttachedNode())
            Assert.Equal(32.0F, v1.Rect.W)
            Assert.Equal(20.0F, v1.Rect.H)
            Assert.Equal(48.0F, v2.Rect.W)
            Assert.Equal(24.0F, v2.Rect.H)
            Assert.Single(v1.Children)
            let contentBefore = v1.Children[0]
            Assert.Single(contentBefore.Children)
            let shapeBefore = contentBefore.Children[0]
            Assert.True(shapeBefore.ShapeStrokeUseCurrentColor)
            Assert.Equal(Color.Hex(0x224488), shapeBefore.EffectiveShapeStrokeColor())

            let updated = rec.Diff(root, Container{
                Width: 200, Height: 200, AlignItems: AlignItems.Start, Color: Color.Hex(0xcc3311),
                Svg{ Source: icon, Key: "icon", Handle: handle, Padding: Edges(4), OnClick: () -> { clicked++ } },
                Svg{ Source: icon, Width: 48 },
            })
            Assert.Same(contentBefore, updated.Children[0].Children[0])
            Assert.Same(shapeBefore, updated.Children[0].Children[0].Children[0])
            Assert.Equal(Color.Hex(0xcc3311), shapeBefore.EffectiveShapeStrokeColor())
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    func SvgPlayingPausesAndResumesAnimation() {
        let asset = SvgSource.Parse("<svg viewBox='0 0 10 10'><path d='M0 0 L10 10' stroke='red' opacity='1'><animate attributeName='opacity' from='1' to='0' dur='1s' fill='freeze'/></path></svg>")
        let pump = MotionPump()
        let rec = Reconciler{ Res: Resolver{}, Pump: pump }
        let root = rec.Mount(Svg{ Source: asset, Playing: true })
        try {
            pump.Sweep(0.0)
            pump.Sweep(0.25)
            let shape = root.Children[0].Children[0].Children[0]
            Assert.InRange(shape.Opacity, 0.70F, 0.80F)
            let _ = rec.Diff(root, Svg{ Source: asset, Playing: false })
            pump.Sweep(0.75)
            Assert.InRange(shape.Opacity, 0.70F, 0.80F)
            let _ = rec.Diff(root, Svg{ Source: asset, Playing: true })
            pump.Sweep(0.25)
            Assert.InRange(shape.Opacity, 0.45F, 0.55F)
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    func CurrentColorPaintOpacityGradientStopsAndLayerElisionWork() {
        let fill = Paint.CurrentColor.WithOpacity(0.5)
        Assert.True(fill.IsCurrentColor)
        Assert.InRange(int32(fill.Color.A), 126, 129)
        let implicitColor Paint = Color.Hex(0x11aa44)
        Assert.False(implicitColor.IsCurrentColor)
        Assert.Equal(Color.Hex(0x11aa44), implicitColor.Color)
        let grad Gradient = LinearGradient(90.0, Color.Rgb(255, 0, 0), Color.Rgb(0, 0, 255))
        let implicitGrad Paint = grad
        Assert.Same(grad, implicitGrad.Gradient)

        let icon = SvgSource.Parse("<svg viewBox='0 0 24 24' color='#336699'>"
            + "<defs><linearGradient id='g'><stop offset='0' stop-color='currentColor'/><stop offset='1' stop-color='#ffffff'/></linearGradient></defs>"
            + "<rect x='1' y='1' width='22' height='22' fill='currentColor' fill-opacity='0.5' stroke='currentColor' stroke-width='2' opacity='0.5'/>"
            + "<rect x='4' y='4' width='10' height='10' fill='url(#g)'/></svg>")
        let rec = Reconciler{ Res: Resolver{} }
        let root = rec.Mount(Svg{ Source: icon, Width: 24, Height: 24 })
        try {
            Layout().Calculate(root, 24.0F, 24.0F)
            let svgGroup = root.Children[0].Children[0]
            let firstShape = svgGroup.Children[0]
            Assert.True(firstShape.ShapeUseCurrentColor)
            Assert.True(firstShape.ShapeStrokeUseCurrentColor)
            let expectedFill = Color.Hex(0x336699).WithAlpha(0.5)
            Assert.Equal(expectedFill, firstShape.EffectiveShapeFillColor())
            Assert.Equal(Color.Hex(0x336699), firstShape.EffectiveShapeStrokeColor())
            let gradShape = svgGroup.Children[1]
            let vgrad = Assert.IsType[VectorLinearGradient](gradShape.ShapeFillGradient)
            Assert.NotNull(vgrad.CurrentColorStops)
            Assert.True(vgrad.CurrentColorStops!![0])
            Assert.False(vgrad.CurrentColorStops!![1])
            let compiler = VulkanSceneCompiler(64)
            compiler.Compile(root, Color.Transparent, 24.0F, 24.0F)
            Assert.Equal(2, compiler.Frame.LayerCount)
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    func VectorPathAndDashPatternOverloadsWork() {
        let tight = VectorPath.Parse("M 10 20 L 30 20 L 30 50 Z")
        Assert.Equal(10.0, tight.ViewBoxX)
        Assert.Equal(20.0, tight.ViewBoxY)
        Assert.Equal(20.0, tight.ViewBoxWidth)
        Assert.Equal(30.0, tight.ViewBoxHeight)

        let sized = VectorPath.Parse("M 0 0 L 24 24", 24.0, 24.0)
        Assert.Equal(0.0, sized.ViewBoxX)
        Assert.Equal(24.0, sized.ViewBoxWidth)
        Assert.Equal(24.0, sized.ViewBoxHeight)

        let circle = VectorPath.Circle()
        Assert.True(PathGeometry.For(circle).HasClosedContour)

        let dashes = DashPattern([]float64{ 4.0, 2.0 })
        Assert.Equal(0.0, dashes.Offset)
        Assert.Equal(2, dashes.Intervals.Count)
    }

    @Fact
    func ColorTryParseSupportsWhitespaceHexRgbAndHsl() {
        Assert.True(Color.TryParse("  #ff8000  ", out var hex))
        Assert.Equal(Color.Rgba(255, 128, 0, 255), hex)
        Assert.True(Color.TryParse("rgb(17, 34, 51)", out var rgb))
        Assert.Equal(Color.Rgba(17, 34, 51, 255), rgb)
        Assert.True(Color.TryParse("rgba(255, 0, 128, 0.5)", out var rgba))
        Assert.InRange(int32(rgba.A), 126, 129)
        Assert.True(Color.TryParse("rgb(100% 0% 50% / 50%)", out var css4))
        Assert.InRange(int32(css4.R), 253, 255)
        Assert.InRange(int32(css4.B), 126, 129)
        Assert.InRange(int32(css4.A), 126, 129)
        Assert.True(Color.TryParse("hsl(0deg, 100%, 50%)", out var hslRed))
        Assert.InRange(int32(hslRed.R), 253, 255)
        Assert.InRange(int32(hslRed.G), 0, 2)
        Assert.True(Color.TryParse("hsla(0.3333333turn 100% 50% / 0.25)", out var hslaGreen))
        Assert.InRange(int32(hslaGreen.G), 253, 255)
        Assert.InRange(int32(hslaGreen.A), 62, 65)
        Assert.False(Color.TryParse("rgb(10, 20)", out var _a))
        Assert.False(Color.TryParse("hsl(120, 50, 50%)", out var _b))
    }

    @Fact
    func RealWorldSvgUnitsClassesZeroSizeSymbolUseNestedSvgClipAndTextWork() {
        let units = SvgSource.Parse("<svg width='1in' height='25.4mm' viewBox='0 0 96 96' class='lucide'><rect x='0' y='0' width='0' height='10' fill='red'/><circle cx='5' cy='5' r='0' fill='blue'/><polyline points='' stroke='green'/><rect x='1pt' y='1em' width='50%' height='10px' fill='#112233'/></svg>").Asset
        Assert.Equal(96.0, units.ViewBoxWidth)
        Assert.InRange(units.ViewBoxHeight, 95.9, 96.1)
        Assert.Equal(2, units.NodeCount)
        let _ = Assert.Throws[SvgParseException](() -> { let _ = SvgSource.Parse("<svg viewBox='0 0 10 10'><style>.a{fill:red}</style><rect width='10' height='10' class='a'/></svg>") })

        let sym = SvgSource.Parse("<svg viewBox='0 0 40 20'><defs><symbol id='dot' viewBox='0 0 10 10'><circle cx='5' cy='5' r='4' fill='currentColor'/></symbol></defs><use href='#dot' x='2' y='2' width='16' height='16'/><use href='#dot' x='22' y='2' width='16' height='16'/></svg>").Asset
        Assert.True(sym.NodeCount >= 3)
        let _ = Assert.Throws[SvgParseException](() -> { let _ = SvgSource.Parse("<svg viewBox='0 0 10 10'><defs><g id='a'><use href='#b'/></g><g id='b'><use href='#a'/></g></defs><use href='#a'/></svg>") })

        let nested = SvgSource.Parse("<svg viewBox='0 0 100 100'><svg x='10' y='20' width='40' height='20' viewBox='0 0 10 10' preserveAspectRatio='xMidYMid meet'><rect width='10' height='10' fill='#00ff00'/></svg></svg>").Asset
        Assert.True(nested.NodeCount >= 2)

        let obbClip = SvgSource.Parse("<svg viewBox='0 0 100 100'><defs><clipPath id='c' clipPathUnits='objectBoundingBox'><rect x='0.25' y='0.25' width='0.5' height='0.5'/></clipPath></defs><rect x='20' y='20' width='60' height='60' fill='#ff0000' clip-path='url(#c)'/></svg>").Asset
        Assert.True(obbClip.NodeAt(1).ClipPath.CommandCount > 0)

        let labeled = SvgSource.Parse("<svg viewBox='0 0 100 40'><text x='50' y='25' text-anchor='middle' font-size='14' fill='currentColor'>Hi <tspan font-weight='bold'>Goo</tspan></text></svg>")
        let resolver = Resolver{}
        let rec = Reconciler{ Res: resolver }
        let root = rec.Mount(Svg{ Source: labeled, Width: 100, Height: 40, Color: Color.White })
        try {
            Layout().Calculate(root, 100.0F, 40.0F)
            let textNode = root.Children[0].Children[0]
            Assert.Equal(NodeKind.Text, textNode.Kind)
            Assert.True(textNode.SvgTextLayout)
            Assert.True(textNode.SvgAlphabeticBaseline)
            textNode.TextScaleFactor = 2.0F
            resolver.ApplyTextScaleTree(root)
            Assert.Equal(1.0F, textNode.TextScaleFactor)
        } finally {
            NodeLifecycle.DisposeTree(root)
        }
    }

    @Fact
    func EvenOddManyHolesWarmZeroAllocAndAdaptiveBandBounds() {
        let sb = StringBuilder("M 20 20 L 1780 20 L 1780 1780 L 20 1780 Z")
        for i in 0 ... 256 {
            let x = 40 + i % 32 * 54
            let y = 40 + i / 32 * 54
            sb.Append(" M $x $y L ${x + 12} $y L ${x + 12} ${y + 12} L $x ${y + 12} Z")
        }
        let path = VectorPath.Parse(sb.ToString(), ElementRect{X: 0, Y: 0, Width: 1800, Height: 1800})
        let geometry = PathGeometry.For(path)
        let encoding = PathBandEncoder.Encode(path)
        Assert.Equal(1028, geometry.QuadraticCount)
        Assert.Equal(1028, encoding.CurveCount)
        Assert.True(encoding.Supports(FillRule.EvenOdd))
        GC.Collect()
        GC.WaitForPendingFinalizers()
        GC.Collect()
        let _ = PathBandEncoder.Encode(path)
        let before = GC.GetAllocatedBytesForCurrentThread()
        for _ in 0 ... 64 {
            Assert.Same(encoding, PathBandEncoder.Encode(path))
        }
        Assert.Equal(0L, GC.GetAllocatedBytesForCurrentThread() - before)

        let largeSb = StringBuilder(8192 * 40)
        for i in 0 ... 8192 {
            let x = i * 37 % 1024
            let y = i * 53 % 1024
            largeSb.Append("M $x $y Q ${x + 16} ${y - 16} ${x + 8} $y L $x ${y + 8} Z ")
        }
        let adaptive = PathBandEncoder.Encode(VectorPath.Parse(largeSb.ToString(), ElementRect{X: 0, Y: 0, Width: 1024, Height: 1024}))
        Assert.InRange(adaptive.HorizontalBandCount, 33, 2048)
        Assert.InRange(adaptive.VerticalBandCount, 33, 2048)
    }

    @Fact
    func SvgVectorEffectRemainsNonInheritedAcrossGroups() {
        let asset = SvgSource.Parse(
            "<svg viewBox='0 0 10 10' stroke='white'>"
            + "<g vector-effect='non-scaling-stroke'>"
            + "<path d='M0 0 L10 10'/>"
            + "<path d='M0 0 L10 10' vector-effect='non-scaling-stroke'/>"
            + "<path d='M0 0 L10 10' vector-effect='non-scaling-stroke' style='vector-effect:none'/>"
            + "<path d='M0 0 L10 10' vector-effect='none' style='vector-effect:non-scaling-stroke'/>"
            + "</g></svg>"
        ).Asset
        let children = asset.Nodes[0].Children[0].Children
        Assert.Equal(VectorEffect.None, children[0].Stroke!!.VectorEffect)
        Assert.Equal(VectorEffect.NonScalingStroke, children[1].Stroke!!.VectorEffect)
        Assert.Equal(VectorEffect.None, children[2].Stroke!!.VectorEffect)
        Assert.Equal(VectorEffect.NonScalingStroke, children[3].Stroke!!.VectorEffect)
    }

    shared {
        private const BasicSvg string = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 20 10\"><path d=\"M0 0 L20 0 L20 10 Z\" fill=\"#123456\"/></svg>"

        private func SamplePath(fileName string) string -> Path.Combine(AppContext.BaseDirectory, "Assets", fileName)
    }
}

private class CustomKeyedVectorCell : Cell {
    private let asset VectorAsset
    private let handles VectorAssetRenderHandles

    internal init(asset VectorAsset, handles VectorAssetRenderHandles) {
        this.asset = asset
        this.handles = handles
    }

    protected override func Build() Blob {
        let tree = asset.BuildStaticTree(ContentFit.Contain, handles)
        tree.Key = "custom-vector-root"
        if tree.Children.Count > 0 {
            tree.Children[0].Key = "custom-vector-shape"
        }
        OwnMotionParticle(VectorAnimationPlayer(this, asset, handles))
        return tree
    }
}
