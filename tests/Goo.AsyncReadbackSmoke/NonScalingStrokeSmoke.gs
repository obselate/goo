package GooAsyncReadbackSmoke

import Goo
import System
import System.Collections.Generic
import System.Diagnostics
import System.Globalization
import System.IO
import System.Text
import System.Threading

class NonScalingStrokeCell : Cell {
    shared {
        private let defaultSource VectorPath = VectorPath.Parse(
            "M 20 20 L 50 20 Q 80 20 65 40 L 25 45 M 25 60 L 60 55 L 65 80 Z M 85 30 L 85 30",
            200.0,
            200.0
        )
        private let clip VectorPath = VectorPath.Parse("M 25 25 L 180 25 L 180 185 L 25 185 Z", 200.0, 200.0)
        private let dash []float64 = []float64{10.0, 6.0}
        private let dots []float64 = []float64{0.0, 9.0}
        private let odd []float64 = []float64{8.0, 3.0, 2.0}
    }
    internal var Source VectorPath = defaultSource
    internal var Reference VectorPath = VectorPath.Empty
    internal var Pose Transform = Transform{TranslateX: 20, TranslateY: 20}
    internal var Style int32
    internal var Stretch bool
    internal var ShadowOffset bool

    protected override func Build() Blob -> Container{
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
            ClipPathFit: ContentFit.None,
            BuildStroke(Source, VectorEffect.NonScalingStroke, Pose),
        },
        Container{
            Width: 200,
            Height: 200,
            Position: PositionType.Absolute,
            Left: 200,
            Top: 0,
            ClipPath: clip,
            ClipPathFit: ContentFit.None,
            BuildStroke(Reference, VectorEffect.None, Transform{}),
        },
    }

    private func BuildStroke(path VectorPath, effect VectorEffect, pose Transform) Shape -> Shape{
        Path: path,
        Fit: Stretch && effect == VectorEffect.NonScalingStroke ? ContentFit.Fill: ContentFit.None,
        Width: Stretch && effect == VectorEffect.NonScalingStroke ? 100: 200,
        Height: Stretch && effect == VectorEffect.NonScalingStroke ? 160: 200,
        Position: PositionType.Absolute,
        Left: 0,
        Top: 0,
        Stroke: Stroke(
            Color.White,
            Style == 3 ? 8.0 : 6.0,
            cap: Style == 3 ? StrokeCap.Square : StrokeCap(Style),
            join: Style == 1 ? StrokeJoin.Round : (Style == 2 ? StrokeJoin.Bevel : StrokeJoin.Miter),
            miterLimit: Style == 3 ? 1.0 : 4.0,
            vectorEffect: effect,
            dashes: Style == 0 ? nil : (Style == 1 ? dash : (Style == 2 ? dots : odd)),
            dashOffset: Style == 1 ? 2.0 : (Style == 3 ? -3.0 : 0.0)
        ),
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
    protected override func Build() Blob -> Shape{
        Path: VectorPath.Parse("M 5 10 L 15 10", 20.0, 20.0),
        Fit: ContentFit.Fill, Width: 100, Height: 100,
        Stroke: Stroke(Color.White, 4, vectorEffect: effect), StrokeInset: false,
    }
}

class NonScalingDashTransitionCell : Cell {
    internal var Expanded bool
    private let path VectorPath = VectorPath.Parse("M 8 20 L 120 20", 128.0, 64.0)

    protected override func Build() Blob -> Shape{
        Width: 128, Height: 64, Path: path, Fit: ContentFit.None, StrokeInset: false,
        Stroke: Stroke(
            Color.White,
            4,
            vectorEffect: VectorEffect.NonScalingStroke,
            dashes: Expanded ? []float64{12, 15} : []float64{4, 8}
        ),
        BoxShadow: BoxShadow{Color: Color.Rgb(255, 0, 0), OffsetY: 16},
        TransitionMs: 1000, TransitionEasing: Easing.Linear,
        TransitionProperties: []TransitionProperty{TransitionProperty.DashIntervals},
    }
}

func VerifyNonScalingDashTransition() {
    let root = NonScalingDashTransitionCell{}
    let window = Window{Title: "Goo non-scaling dash transition", Size: LayoutSize(128, 64),
        Root: root, Background: Color.Black, VSync: false}.Open()
    try {
        WindowReadbackTestFixture.StabilizeNativeMetrics(window)
        let metrics = WindowReadbackTestFixture.Metrics(window)
        var matches = true
        for index in 0 ... 4 {
            if index == 1 {
                root.Expanded = true
                root.RequestRebuild()
            }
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
    try {
        Console.SetError(errors)
        VerifyNonScalingDashTransition()
        VerifyNonScalingStrokePixels()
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
    let poses = []Transform{
        Transform{TranslateX: 20, TranslateY: 20, Scale: 0.5},
        Transform{TranslateX: 20, TranslateY: 20},
        Transform{TranslateX: 20, TranslateY: 20, Scale: 2.0},
        Transform{TranslateX: 20, TranslateY: 20, ScaleX: 1.7, ScaleY: 0.6, SkewX: 25, SkewY: -10, Rotate: 25},
        Transform{TranslateX: 150, TranslateY: 20, ScaleX: -1.3, ScaleY: 0.8},
        Transform{TranslateX: 40, TranslateY: 40},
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
        RenderNonScalingStrokePair(
            session,
            root,
            reference,
            dpi,
            "dpi=" + dpi.ToString(CultureInfo.InvariantCulture)
            + " pose=" + poseIndex.ToString() + " style=" + style.ToString()
        )
    }
    let flat = []VectorPath{
        VectorPath.Parse("M 40 40 L 120 40", 200.0, 200.0),
        VectorPath.Parse("M 40 40 L 40 120", 200.0, 200.0),
        VectorPath.Parse("M 60 60 L 60 60", 200.0, 200.0),
        VectorPath.Parse("M 60 60 L 60 60 L 60 60 Z", 200.0, 200.0),
        VectorPath.Parse("M 60 60 L 60 60 Z", 200.0, 200.0),
    }
    for index in 0 ... flat.Length {
        root.Source = flat[index]
        root.Style = index == 4 ? 1: 3
        root.Stretch = false
        root.ShadowOffset = true
        root.Pose = Transform{TranslateX: 25, TranslateY: 20}
        let reference = NonScalingStrokeHostPath(root.Source, NonScalingStrokeHostMatrix(root.Pose, false))
        RenderNonScalingStrokePair(session, root, reference, 2.0, "flat=" + index.ToString())
    }
    for effect in []VectorEffect{VectorEffect.None, VectorEffect.NonScalingStroke} {
        let pending = session.RenderAsync(FittedStrokeCell(effect),
            OffscreenRenderOptions{ Size: LayoutSize(100, 100), PixelWidth: 100, PixelHeight: 100, Background: Color.Black, MaxBytes: 134217728L },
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
        Require(frame.Pixels[(44 * 100 + 50) * 4] == (effect == VectorEffect.None ? 255 : 0),
            "Default stroke width must scale from view-box units, unlike NonScalingStroke")
        Require(frame.Pixels[(50 * 100 + 50) * 4] == 255, "Fitted stroke center must remain painted")
        Require(frame.Pixels[(38 * 100 + 50) * 4] == 0, "Fitted stroke must not exceed its width")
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
    let options = OffscreenRenderOptions{
        Size: LayoutSize(400, 200),
        PixelWidth: int32(400.0 * dpi),
        PixelHeight: int32(200.0 * dpi),
        Background: Color.Black,
        MaxBytes: 134217728L,
    }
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

func NonScalingStrokeHostMatrix(pose Transform, stretch bool) Affine2D {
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
    let sb = StringBuilder()
    let inv = CultureInfo.InvariantCulture
    for contourIndex in 0 ... geometry.ContourCount {
        let contour = geometry.Contours[contourIndex]
        if contour.Start == contour.End {
            continue
        }
        let first = geometry.Quadratics[contour.Start]
        let mx = float64(matrix.A * first.X0 + matrix.C * first.Y0 + matrix.TX)
        let my = float64(matrix.B * first.X0 + matrix.D * first.Y0 + matrix.TY)
        sb.Append("M ").Append(mx.ToString("R", inv)).Append(' ').Append(my.ToString("R", inv)).Append(' ')
        for index in contour.Start ... contour.End {
            let curve = geometry.Quadratics[index]
            let cx = float64(matrix.A * curve.CX + matrix.C * curve.CY + matrix.TX)
            let cy = float64(matrix.B * curve.CX + matrix.D * curve.CY + matrix.TY)
            let x1 = float64(matrix.A * curve.X1 + matrix.C * curve.Y1 + matrix.TX)
            let y1 = float64(matrix.B * curve.X1 + matrix.D * curve.Y1 + matrix.TY)
            sb.Append("Q ").Append(cx.ToString("R", inv)).Append(' ').Append(cy.ToString("R", inv)).Append(' ')
                .Append(x1.ToString("R", inv)).Append(' ').Append(y1.ToString("R", inv)).Append(' ')
        }
        if contour.Closed {
            sb.Append("Z ")
        }
    }
    return VectorPath.Parse(sb.ToString(), 200.0, 200.0)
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
