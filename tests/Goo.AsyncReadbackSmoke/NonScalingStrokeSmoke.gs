package GooAsyncReadbackSmoke

import Goo
import System
import System.Collections.Generic
import System.Diagnostics
import System.Globalization
import System.IO
import System.Threading

class NonScalingStrokeCell : Cell {
    shared {
        private let defaultSource VectorPath = PathBuilder(0.0, 0.0, 200.0, 200.0)
            .MoveTo(20.0, 20.0)
            .LineTo(50.0, 20.0)
            .QuadraticTo(80.0, 20.0, 65.0, 40.0)
            .LineTo(25.0, 45.0)
            .MoveTo(25.0, 60.0)
            .LineTo(60.0, 55.0)
            .LineTo(65.0, 80.0)
            .Close()
            .MoveTo(85.0, 30.0)
            .LineTo(85.0, 30.0)
            .Build()
        private let clip VectorPath = PathBuilder(0.0, 0.0, 200.0, 200.0)
            .MoveTo(25.0, 25.0)
            .LineTo(180.0, 25.0)
            .LineTo(180.0, 185.0)
            .LineTo(25.0, 185.0)
            .Close()
            .Build()
        private let dash DashPattern = DashPattern([]float64{10.0, 6.0}, 2.0)
        private let dots DashPattern = DashPattern([]float64{0.0, 9.0}, 0.0)
        private let odd DashPattern = DashPattern([]float64{8.0, 3.0, 2.0}, -3.0)
    }
    internal var Source VectorPath = defaultSource
    internal var Reference VectorPath = VectorPath.Empty
    internal var Pose PanelTransform = PanelTransform{TranslateX: 20, TranslateY: 20}
    internal var Style int32
    internal var Stretch bool
    internal var ShadowOffset bool

    override func Build() Blob -> Container{
        Width: 400,
        Height: 200,
        Position: PositionType.Relative,
        Container{
            Width: 200,
            Height: 200,
            Position: PositionType.Absolute,
            Left: 0,
            Top: 0,
            ClipPath: clip,
            ClipPathFit: ShapeFit.None,
            Stroke(Source, VectorEffect.NonScalingStroke, Pose),
        },
        Container{
            Width: 200,
            Height: 200,
            Position: PositionType.Absolute,
            Left: 200,
            Top: 0,
            ClipPath: clip,
            ClipPathFit: ShapeFit.None,
            Stroke(Reference, VectorEffect.None, PanelTransform{}),
        },
    }

    private func Stroke(path VectorPath, effect VectorEffect, pose PanelTransform) Shape -> Shape{
        Path: path,
        Fit: Stretch && effect == VectorEffect.NonScalingStroke ? ShapeFit.Fill: ShapeFit.None,
        Width: Stretch && effect == VectorEffect.NonScalingStroke ? 100: 200,
        Height: Stretch && effect == VectorEffect.NonScalingStroke ? 160: 200,
        Position: PositionType.Absolute,
        Left: 0,
        Top: 0,
        Stroke: VectorStroke(Style == 3 ? 8.0: 6.0, Color.White){
          .Cap: Style == 3 ? StrokeCap.Square: StrokeCap(Style),
          .Join: Style == 1 ? StrokeJoin.Round: (Style == 2 ? StrokeJoin.Bevel: StrokeJoin.Miter),
          .MiterLimit: Style == 3 ? 1.0: 4.0,
          .Dashes: Style == 0 ? default(DashPattern?): (Style == 1 ? dash: (Style == 2 ? dots: odd)),
          .VectorEffect: effect},
        StrokeStart: Style == 1 ? 0.1: (Style == 3 ? 0.2: 0.0),
        StrokeEnd: Style == 1 ? 0.85: (Style == 3 ? 0.9: 1.0),
        StrokeInset: false,
        TransformOriginX: 0,
        TransformOriginY: 0,
        Transform: pose,
        BoxShadow: BoxShadow{Color: Color.Rgb(255, 0, 0), OffsetX: ShadowOffset ? 10: 0, OffsetY: ShadowOffset ? 8: 0,},
    }
}

class FittedStrokeCell(effect VectorEffect) : Cell {
    override func Build() Blob -> Shape{
        Path: PathBuilder(0.0, 0.0, 20.0, 20.0).MoveTo(5.0, 10.0).LineTo(15.0, 10.0).Build(),
        Fit: ShapeFit.Fill, Width: 100, Height: 100,
        Stroke: VectorStroke(4, effect == VectorEffect.NonScalingStroke ? Color.Rgb(255, 253, 252) : Color.White){.VectorEffect: effect}, StrokeInset: false,
    }
}

class NonScalingDashTransitionCell : Cell {
    internal let Expanded State[bool] = State[bool](false)
    internal let Probe State[bool] = State[bool](true)
    private let path VectorPath = PathBuilder(0, 0, 128, 64).MoveTo(8, 20).LineTo(120, 20).Build()

    override func Build() Blob -> Shape{
        Width: 128, Height: 64, Path: path, Fit: ShapeFit.None, StrokeInset: false,
        Stroke: VectorStroke(4, Probe.Value ? Color.Rgb(255, 253, 251) : Color.White){
            .VectorEffect: VectorEffect.NonScalingStroke,
            .Dashes: DashPattern(Expanded.Value ? []float64{12, 15} : []float64{4, 8}, 0),
        },
        BoxShadow: BoxShadow{Color: Color.Rgb(255, 0, 0), OffsetY: 16},
        TransitionMs: 1000, TransitionEasing: Easing.Linear,
        TransitionProperties: []TransitionProperty{TransitionProperty.DashIntervals},
    }
}

func FormatDiagFloat(name string, r uint8, g uint8, b uint8) string {
    let bits = (uint32(r) << 24) | (uint32(g) << 16) | (uint32(b) << 8)
    let value = BitConverter.UInt32BitsToSingle(bits)
    let hex = bits.ToString("X8")
    return "$name=${value.ToString(CultureInfo.InvariantCulture)}(0x$hex)"
}

func VerifyNonScalingDashTransition() {
    let root = NonScalingDashTransitionCell{}
    let window = Window{Title: "Goo non-scaling dash transition", Size: LayoutSize(128, 64),
        Root: root, Background: Color.Black, VSync: false}.Open()
    try {
        WindowReadbackTestFixture.StabilizeNativeMetrics(window)
        let metrics = WindowReadbackTestFixture.Metrics(window)
        WindowReadbackTestFixture.ForceRender(window, 0.0, 10.0)
        let probeFrame = PrimitiveReadback(window, metrics)
        let dashSamples = List[string]()
        let p9 = PrimitiveLogicalPixel(probeFrame.Pixels, probeFrame.Width, metrics, 9.0, 20.0)
        dashSamples.Add("px9=${p9[0]}/${p9[1]}/${p9[2]}")
        let p10 = PrimitiveLogicalPixel(probeFrame.Pixels, probeFrame.Width, metrics, 10.0, 20.0)
        dashSamples.Add("px10=${p10[0]}/${p10[1]}/${p10[2]}")
        let dashFields = [](int32, string){
            (12, "matW"), (14, "aX"), (16, "aY"), (18, "t"), (20, "posX"), (22, "posY"),
        }
        for (sx, label) in dashFields {
            let p = PrimitiveLogicalPixel(probeFrame.Pixels, probeFrame.Width, metrics, float64(sx), 20.0)
            dashSamples.Add(FormatDiagFloat(label, p[0], p[1], p[2]))
        }
        Console.WriteLine("diag-dash: " + string.Join(" ", dashSamples))
        root.Probe.Value = false
        var matches = true
        for index in 0 ... 4 {
            if index == 1 { root.Expanded.Value = true }
            if index >= 2 { WindowReadbackTestFixture.UpdateTreeOnly(window, 0.5) }
            WindowReadbackTestFixture.ForceRender(window, 0.0, 10.0)
            let frame = PrimitiveReadback(window, metrics)
            let expected = index < 2 ? 24 : (index == 2 ? 39 : 54)
            for y in []int32{20, 36} {
                var previous = false
                var first = -1
                var runs = 0
                var span = 0
                for x in 4 ... 116 {
                    let pixel = PrimitiveLogicalPixel(frame.Pixels, frame.Width, metrics, float64(x), float64(y))
                    let painted = pixel[0] > uint8(127)
                    if painted && !previous {
                        runs++
                        if runs == 1 { first = x }
                        if runs == 3 { span = x - first }
                    }
                    previous = painted
                }
                Console.WriteLine("non-scaling dash transition: sample=$index row=$y two-period span=$span expected=$expected")
                matches = matches && span == expected
            }
        }
        Require(matches, "Non-scaling dash transition used stale GPU intervals")
    } finally {
        window.Close()
    }
}

func RunNonScalingStrokeSmoke() {
    let errors = StringWriter()
    let previousError = Console.Error
    var firstFailure Exception? = nil
    try {
        Console.SetError(errors)
        try {
            VerifyNonScalingStrokePixels()
        } catch (error Exception) {
            Console.WriteLine("non-scaling stroke pixels failed: " + error.Message)
            if firstFailure == nil { firstFailure = error }
        }
        try {
            VerifyNonScalingDashTransition()
        } catch (error Exception) {
            Console.WriteLine("non-scaling dash transition failed: " + error.Message)
            if firstFailure == nil { firstFailure = error }
        }
        if let failure = firstFailure {
            throw failure
        }
    } catch (error Exception) {
        previousError.Write(errors.ToString())
        previousError.WriteLine(error)
        throw error
    } finally {
        Console.SetError(previousError)
    }
    ReadbackValidateCommonDiagnostics(errors.ToString())
    Console.WriteLine("non-scaling-stroke: cases=15 validation=0 cleanup=1")
}

func VerifyNonScalingStrokePixels() {
    let root = NonScalingStrokeCell()
    let creation = OffscreenRenderSession.Create()
    Require(
        creation.Status == OffscreenRenderStatus.Success && creation.Session != nil,
        "Stroke offscreen session creation failed"
    )
    using let session = creation.Session!!
    let failures = List[string]()
    let poses = []PanelTransform{
        PanelTransform{TranslateX: 20, TranslateY: 20, Scale: 0.5},
        PanelTransform{TranslateX: 20, TranslateY: 20},
        PanelTransform{TranslateX: 20, TranslateY: 20, Scale: 2.0},
        PanelTransform{TranslateX: 20, TranslateY: 20, ScaleX: 1.7, ScaleY: 0.6, SkewX: 25, SkewY: -10, Rotate: 25},
        PanelTransform{TranslateX: 150, TranslateY: 20, ScaleX: -1.3, ScaleY: 0.8},
        PanelTransform{TranslateX: 40, TranslateY: 40},
    }
    let cases = [](int32, int32, float64){
        (0, 0, 1.0),
        (1, 1, 1.5),
        (2, 2, 2.0),
        (3, 3, 1.0),
        (3, 1, 2.0),
        (4, 0, 1.5),
        (4, 2, 1.0),
        (5, 3, 2.0),
    }
    for (poseIndex, style, dpi) in cases {
        root.Pose = poses[poseIndex]
        root.Style = style
        root.Stretch = poseIndex == 5
        root.ShadowOffset = poseIndex == 1
        let matrix = NonScalingStrokeHostMatrix(root.Pose, root.Stretch)
        let reference = NonScalingStrokeHostPath(root.Source, matrix)
        try {
            RenderNonScalingStrokePair(
                session,
                root,
                reference,
                dpi,
                "dpi=" + dpi.ToString(CultureInfo.InvariantCulture)
                + " pose=" + poseIndex.ToString() + " style=" + style.ToString()
            )
        } catch (error Exception) {
            Console.WriteLine("non-scaling pair fail: " + error.Message)
            failures.Add(error.Message)
        }
    }
    let flat = []VectorPath{
        PathBuilder(0.0, 0.0, 200.0, 200.0).MoveTo(40.0, 40.0).LineTo(120.0, 40.0).Build(),
        PathBuilder(0.0, 0.0, 200.0, 200.0).MoveTo(40.0, 40.0).LineTo(40.0, 120.0).Build(),
        PathBuilder(0.0, 0.0, 200.0, 200.0).MoveTo(60.0, 60.0).LineTo(60.0, 60.0).Build(),
        PathBuilder(0.0, 0.0, 200.0, 200.0)
            .MoveTo(60.0, 60.0)
            .LineTo(60.0, 60.0)
            .LineTo(60.0, 60.0)
            .Close()
            .Build(),
        PathBuilder(0.0, 0.0, 200.0, 200.0).MoveTo(60.0, 60.0).Close().Build(),
    }
    for index in 0 ... flat.Length {
        root.Source = flat[index]
        root.Style = index == 4 ? 1: 3
        root.Stretch = false
        root.ShadowOffset = true
        root.Pose = PanelTransform{TranslateX: 25, TranslateY: 20}
        let reference = NonScalingStrokeHostPath(root.Source, NonScalingStrokeHostMatrix(root.Pose, false))
        try {
            RenderNonScalingStrokePair(session, root, reference, 2.0, "flat=" + index.ToString())
        } catch (error Exception) {
            Console.WriteLine("non-scaling pair fail: " + error.Message)
            failures.Add(error.Message)
        }
    }
    for effect in []VectorEffect{VectorEffect.None, VectorEffect.NonScalingStroke} {
        let pending = session.RenderAsync(FittedStrokeCell(effect),
            OffscreenRenderOptions(LayoutSize(100, 100), 100u, 100u, Color.Black, 134217728L),
            CancellationToken.None)
        let deadline = Environment.TickCount64 + 10000L
        while !pending.IsCompleted && Environment.TickCount64 < deadline {
            session.Service()
            Thread.Sleep(1)
        }
        Require(pending.IsCompleted, "Fitted stroke readback timed out")
        let result = pending.GetAwaiter().GetResult()
        Require(result.Status == OffscreenRenderStatus.Success && result.Capture != nil,
            "Fitted stroke readback failed")
        let frame = result.Capture!!
        if effect == VectorEffect.NonScalingStroke {
            let samples = List[string]()
            let fittedFields = [](int32, string){
                (26, "matX"), (28, "matW"), (30, "pathX"), (32, "pathY"), (34, "stepYY"),
                (36, "aX"), (38, "aY"), (42, "cZ"), (44, "cW"), (46, "t"), (48, "posX"), (49, "posY"),
            }
            for (sx, label) in fittedFields {
                let idx = (50 * 100 + sx) * 4
                samples.Add(FormatDiagFloat(label, frame.Pixels[idx], frame.Pixels[idx + 1], frame.Pixels[idx + 2]))
            }
            let idx40 = (50 * 100 + 40) * 4
            samples.Add("px40=${frame.Pixels[idx40]}/${frame.Pixels[idx40 + 1]}/${frame.Pixels[idx40 + 2]}")
            let idx50 = (50 * 100 + 50) * 4
            samples.Add("px50=${frame.Pixels[idx50]}/${frame.Pixels[idx50 + 1]}/${frame.Pixels[idx50 + 2]}")
            Console.WriteLine("diag-fitted: " + string.Join(" ", samples))
        }
        try {
            Require(frame.Pixels[(44 * 100 + 50) * 4] == (effect == VectorEffect.None ? 255 : 0),
                "Default stroke width must scale from view-box units, unlike NonScalingStroke")
            Require(frame.Pixels[(50 * 100 + 50) * 4] == 255, "Fitted stroke center must remain painted")
            Require(frame.Pixels[(38 * 100 + 50) * 4] == 0, "Fitted stroke must not exceed its width")
        } catch (error Exception) {
            Console.WriteLine("non-scaling fitted fail: effect=$effect " + error.Message)
            failures.Add(error.Message)
        }
    }
    if failures.Count > 0 {
        throw InvalidOperationException(string.Join(" | ", failures))
    }
}

func RenderNonScalingStrokePair(
    session OffscreenRenderSession,
    source NonScalingStrokeCell,
    reference VectorPath,
    dpi float64,
    context string
) {
    let page = NonScalingStrokeCell{
        Source: source.Source,
        Reference: reference,
        Pose: source.Pose,
        Style: source.Style,
        Stretch: source.Stretch,
        ShadowOffset: source.ShadowOffset,
    }
    let options = OffscreenRenderOptions(
        LayoutSize(400, 200),
        uint32(400.0 * dpi),
        uint32(200.0 * dpi),
        Color.Black,
        134217728L
    )
    let pending = session.RenderAsync(page, options, CancellationToken.None)
    let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 30L
    while !pending.IsCompleted && Stopwatch.GetTimestamp() < deadline {
        session.Service()
        Thread.Sleep(1)
    }
    Require(pending.IsCompleted, "Offscreen stroke did not complete: " + context)
    let result = pending.GetAwaiter().GetResult()
    Require(
        result.Status == OffscreenRenderStatus.Success && result.Capture != nil,
        "Offscreen stroke failed: " + context + " " + result.Status.ToString() + " " + result.Error
    )
    CompareNonScalingStrokePixels(result.Capture!!, context)
}

func NonScalingStrokeHostMatrix(pose PanelTransform, stretch bool) Affine2D {
    let rad = float32(pose.Rotate) * MathF.PI / 180.0F
    let cos = MathF.Cos(rad)
    let sin = MathF.Sin(rad)
    let tanX = MathF.Tan(float32(pose.SkewX) * MathF.PI / 180.0F)
    let tanY = MathF.Tan(float32(pose.SkewY) * MathF.PI / 180.0F)
    let scale = pose.Scale == 0.0 ? 1.0F : float32(pose.Scale)
    let sx = scale * (pose.ScaleX == 0.0 ? 1.0F : float32(pose.ScaleX))
    let sy = scale * (pose.ScaleY == 0.0 ? 1.0F : float32(pose.ScaleY))
    let mapX = stretch ? 0.5F : 1.0F
    let mapY = stretch ? 0.8F : 1.0F
    return Affine2D{
        A: (cos - sin * tanY) * sx * mapX,
        B: (sin + cos * tanY) * sx * mapX,
        C: (cos * tanX - sin) * sy * mapY,
        D: (sin * tanX + cos) * sy * mapY,
        TX: float32(pose.TranslateX.Value),
        TY: float32(pose.TranslateY.Value),
    }
}

func NonScalingStrokeHostPath(path VectorPath, matrix Affine2D) VectorPath {
    let geometry = PathGeometry.For(path)
    let builder = PathBuilder(0.0, 0.0, 200.0, 200.0)
    for contourIndex in 0 ... geometry.ContourCount {
        let contour = geometry.Contours[contourIndex]
        if contour.Start == contour.End {
            continue
        }
        let first = geometry.Quadratics[contour.Start]
        builder.MoveTo(
            matrix.A * first.X0 + matrix.C * first.Y0 + matrix.TX,
            matrix.B * first.X0 + matrix.D * first.Y0 + matrix.TY
        )
        for index in contour.Start ... contour.End {
            let curve = geometry.Quadratics[index]
            builder.QuadraticTo(
                matrix.A * curve.CX + matrix.C * curve.CY + matrix.TX,
                matrix.B * curve.CX + matrix.D * curve.CY + matrix.TY,
                matrix.A * curve.X1 + matrix.C * curve.Y1 + matrix.TX,
                matrix.B * curve.X1 + matrix.D * curve.Y1 + matrix.TY
            )
        }
        if contour.Closed {
            builder.Close()
        }
    }
    return builder.Build()
}

func CompareNonScalingStrokePixels(frame WindowCapture, context string) {
    let width = int32(frame.Width)
    let height = int32(frame.Height)
    let half = width / 2
    let rowBytes = int32(frame.RowBytes)
    var interior = 0
    for y in 1 ... height - 1 {
        for x in 1 ... half - 1 {
            var minimum = 255
            var maximum = 0
            for dy in -1 ... 2 {
                for dx in -1 ... 2 {
                    let value = int32(frame.Pixels[(y + dy) * rowBytes + (half + x + dx) * 4])
                    minimum = Math.Min(minimum, value)
                    maximum = Math.Max(maximum, value)
                }
            }
            let actual = int32(frame.Pixels[y * rowBytes + x * 4])
            if minimum >= 190 {
                interior++
            }
            if (minimum >= 190 && actual < 90) || (maximum <= 1 && actual > 30) {
                throw InvalidOperationException(
                    "Non-scaling stroke differs from host-space CPU stroke: " + context
                    + " x=" + x.ToString() + " y=" + y.ToString() + " actual=" + actual.ToString()
                    + "/" + frame.Pixels[y * rowBytes + x * 4 + 1].ToString()
                    + "/" + frame.Pixels[y * rowBytes + x * 4 + 2].ToString()
                    + " reference=" + minimum.ToString() + "/" + maximum.ToString()
                    + " center=" + frame.Pixels[y * rowBytes + (half + x) * 4].ToString()
                    + "/" + frame.Pixels[y * rowBytes + (half + x) * 4 + 1].ToString()
                    + "/" + frame.Pixels[y * rowBytes + (half + x) * 4 + 2].ToString()
                )
            }
        }
    }
    Require(interior >= 20, "Stroke proof did not compare enough interior pixels: " + context)
}
