package Goo

import System
import System.Diagnostics
import System.Reflection
import Xunit

public class PaintBindingFixtures {
    @Fact
    public func PaintSlotsTickWithoutBuildOrLayoutContract() -> UiTestThread.Check(
        check_PaintSlotsTickWithoutBuildOrLayoutContract
    )

    private func check_PaintSlotsTickWithoutBuildOrLayoutContract() bool {
        for lane in 0 ... 2 {
            for field in 0 ... 4 {
                for repeat in 0 ... 2 {
                    let cell = PaintSlotCell(lane, field)
                    let window = Window{Root: cell, Size: LayoutSize(320, 240),}
                    let sink = PaintSlotProfile()
                    let profiler = cast[FrameProfiler](
                        typeof(Window).GetField("profiler", BindingFlags.Instance | BindingFlags.NonPublic)!!.GetValue(
                            window
                        )
                    )
                    profiler.Sink = sink
                    let compiler = VulkanSceneCompiler(64)
                    try {
                        window.UpdateTree()
                        paint(window, compiler)
                        cell.Start()
                        window.UpdateTree(2.0)
                        paint(window, compiler)
                        cell.Number.Snap(1.0)
                        cell.Colour.Snap(Color.Black)
                        cell.Translation.Snap(Point{})
                        cell.Start()
                        window.UpdateTree()
                        paint(window, compiler)
                        let builds = cell.Builds
                        let layouts = sink.Layouts
                        var paints = 0
                        var steadyBytes int64
                        var terminalBytes int64
                        let before = GC.GetAllocatedBytesForCurrentThread()
                        for tick in 0 ... 120 {
                            let sample = GC.GetAllocatedBytesForCurrentThread()
                            window.UpdateTree(1.0 / 64.0)
                            if paint(window, compiler) {
                                paints++
                            }
                            let allocated = GC.GetAllocatedBytesForCurrentThread() - sample
                            if tick == 119 {
                                terminalBytes = allocated
                            } else {
                                steadyBytes += allocated
                            }
                        }
                        let bytes = GC.GetAllocatedBytesForCurrentThread() - before
                        let n = cell.Handle.AttachedNode()!!
                        let reached = switch field {
                            case 0: Math.Abs(n.Opacity - 0.25F) < 0.00001F
                            case 1: n.BackgroundColor.G == uint8(255) && n.BackgroundColor.R == uint8(0)
                            case 2: Transforming.TranslateX(n).Value == 100.0F && Transforming.TranslateY(n)
                                .Value == 50.0F
                            case _: Transforming.Scale(n) == 2.0F
                        }
                        if !reached || sink.Layouts != layouts || paints != 120 {
                            return false
                        }
                        if lane == 1 && cell.Builds != builds {
                            return false
                        }
                        if repeat == 1 && lane == 1 && field < 2 && steadyBytes != 0 {
                            return false
                        }
                    } finally {
                        window.Close()
                    }
                }
            }
        }
        let radiusCell = BorderRadiusPaintSlotCell()
        let radiusWindow = Window{Root: radiusCell, Size: LayoutSize(200, 100)}
        try {
            radiusWindow.UpdateTree()
            let builds = radiusCell.Builds
            radiusCell.RadiusAnim.Set(Length.Px(16))
            radiusWindow.UpdateTree()
            if radiusCell.Builds != builds || radiusCell.BoxHandle.AttachedNode()!!.BorderRadius.Value != 16.0F {
                return false
            }
        } finally {
            radiusWindow.Close()
        }
        let dashCell = DashMotionFixtureCell()
        let dashWindow = Window{Size: LayoutSize(120, 120), Root: dashCell}
        try {
            dashWindow.UpdateTree(0.0)
            dashCell.DashOffsetAnim.Set(12.5)
            dashWindow.UpdateTree(0.016)
            let node = dashWindow.Tree!!
            if Math.Abs(node.Dashes!!.Offset - 12.5) > 0.001 {
                return false
            }
            dashCell.StrokeWidth = 4.0
            dashCell.Dashes = []float64{6.0, 4.0}
            dashCell.TriggerRebuild()
            dashWindow.UpdateTree(0.016)
            if Math.Abs(node.Dashes!!.Offset - 12.5) > 0.001 || node.ShapeStrokeWidth.Value != 4.0F {
                return false
            }
        } finally {
            dashWindow.Close()
        }
        return true
    }

    @Fact
    public func PaintSlotsPrecedenceAndRemovalContract() -> UiTestThread.Check(
        check_PaintSlotsPrecedenceAndRemovalContract
    )

    private func check_PaintSlotsPrecedenceAndRemovalContract() bool {
        let cell = PaintSlotCell(1, 0)
        cell.Duration = 1000.0
        let window = Window{Root: cell, Size: LayoutSize(320, 240),}
        try {
            window.UpdateTree()
            let n = cell.Handle.AttachedNode()!!
            cell.Number.Set(0.4)
            window.UpdateTree()
            let binding = n.PaintBindings!![0]
            cell.Declared = 0.2
            cell.RequestRebuild()
            window.UpdateTree()
            if Math.Abs(n.Opacity - 0.4F) > 0.00001F || n.PaintBindings!![0] != binding
            || n.Transitions?.Count > 0 {
                return false
            }
            let other = cell.Animate(0.8)
            cell.Replacement = other
            cell.RequestRebuild()
            window.UpdateTree()
            if Math.Abs(n.Opacity - 0.8F) > 0.00001F {
                return false
            }
            cell.Number.Set(0.1)
            window.UpdateTree()
            if Math.Abs(n.Opacity - 0.8F) > 0.00001F {
                return false
            }
            cell.Bound = false
            cell.RequestRebuild()
            window.UpdateTree()
            if Math.Abs(n.Opacity - 0.8F) > 0.00001F || n.PaintBindings != nil {
                return false
            }
            window.UpdateTree(0.5)
            if Math.Abs(n.Opacity - 0.5F) > 0.00001F {
                return false
            }
            window.UpdateTree(0.5)
            if Math.Abs(n.Opacity - 0.2F) > 0.00001F {
                return false
            }
            cell.Duration = 0.0
            cell.Bound = true
            cell.RequestRebuild()
            window.UpdateTree()
            cell.Bound = false
            cell.RequestRebuild()
            window.UpdateTree()
            return Math.Abs(n.Opacity - 0.2F) < 0.00001F
        } finally {
            window.Close()
        }
    }

    @Fact
    public func PaintSlotsWakeDisposeAndRetireContract() -> UiTestThread.Check(
        check_PaintSlotsWakeDisposeAndRetireContract
    )

    private func check_PaintSlotsWakeDisposeAndRetireContract() bool {
        let cell = PaintSlotCell(1, 0)
        let window = Window{Root: cell, Size: LayoutSize(320, 240),}
        var wakes = 0
        try {
            window.UpdateTree()
            let n = cell.Handle.AttachedNode()!!
            let wake = window.PaintMotionPump.PaintWake
            window.PaintMotionPump.PaintWake = () -> {
                wakes++
                wake?.Invoke()
            }
            cell.Number.Set(0.4)
            if wakes != 1 ||
                cast[int32](
                typeof(Window).GetField(
                    "pendingRetainedInvalidation",
                    BindingFlags.Instance | BindingFlags.NonPublic
                )!!.GetValue(window)
            ) != 1 {
                return false
            }
            window.UpdateTree()
            if Math.Abs(n.Opacity - 0.4F) > 0.00001F || cell.Builds != 1 {
                return false
            }
            cell.Number.Snap(0.3)
            if wakes != 2 {
                return false
            }
            window.UpdateTree()
            cell.Number.To(0.8, Motion.Tween(TimeSpan.FromMilliseconds(1000.0)))
            window.PaintMotionPump.ReducedMotion = true
            window.UpdateTree()
            if cell.Number.IsRunning || Math.Abs(n.Opacity - 0.8F) > 0.00001F {
                return false
            }
            cell.DisposeMounted()
            window.UpdateTree()
            if n.PaintBindings != nil || n.Opacity != 1.0F {
                return false
            }
        } finally {
            window.Close()
        }
        let source = MotionFixtureCell{}
        let target = PaintSlotCell(1, 0)
        let host = Window{Root: target, Size: LayoutSize(320, 240),}
        try {
            source.BindPump(host.PaintMotionPump)
            let anim = source.Animate(0.5)
            target.Replacement = anim
            host.UpdateTree()
            let retired = target.Handle.AttachedNode()!!
            NodeLifecycle.DisposeTree(retired)
            if retired.PaintBindings != nil {
                return false
            }
            var retiredWakes = 0
            host.PaintMotionPump.PaintWake = () -> {
                retiredWakes++
            }
            anim.Set(0.7)
            host.UpdateTree()
            return retiredWakes == 0 && retired.Opacity == 0.5F
        } finally {
            source.DisposeMounted()
            host.Close()
        }
    }

    @Fact
    public func PaintSlotsRejectOtherWindowsAndPropagateColorContract() -> UiTestThread.Check(
        check_PaintSlotsRejectOtherWindowsAndPropagateColorContract
    )

    private func check_PaintSlotsRejectOtherWindowsAndPropagateColorContract() bool {
        let source = PaintSlotCell(1, 0)
        let first = Window{Root: source, Size: LayoutSize(320, 240),}
        let target = PaintSlotCell(1, 0)
        let second = Window{Root: target, Size: LayoutSize(320, 240),}
        try {
            first.UpdateTree()
            target.Replacement = source.Number
            var rejected = false
            try {
                second.UpdateTree()
            } catch (_ InvalidOperationException) {
                rejected = true
            }
            if !rejected {
                return false
            }
        } finally {
            second.Close()
            first.Close()
        }
        let cell = PaintSlotCell(1, 1)
        cell.InheritColor = true
        let window = Window{Root: cell, Size: LayoutSize(320, 240),}
        try {
            window.UpdateTree()
            cell.Colour.Set(Color.White)
            window.UpdateTree()
            let n = cell.Handle.AttachedNode()!!
            let style = Style{Animated: AnimatedStyle{Color: cell.Colour}}
            if style.TryGetTextStyle(out var properties) {
                return false
            }
            return n.Color == Color.White && n.Children[0].Color == Color.White
            && n.Children[1].Color == Color.Black && cell.Builds == 1
        } finally {
            window.Close()
        }
    }

    @Fact
    public func PaintSlotsAcceptCustomSimulationContract() -> UiTestThread.Check(
        check_PaintSlotsAcceptCustomSimulationContract
    )

    private func check_PaintSlotsAcceptCustomSimulationContract() bool {
        let cell = PaintSlotCell(1, 0)
        let window = Window{Root: cell, Size: LayoutSize(320, 240),}
        try {
            window.UpdateTree()
            cell.Number.Play(
                0.75,
                0.25,
                Motion.Delay(TimeSpan.FromMilliseconds(500.0), (from float64, to float64, velocity float64) -> PaintSlotSpring(from, to, velocity))
            )
            window.UpdateTree(0.25)
            if cell.Number.Value != 0.75 || cell.Handle.AttachedNode()!!.Opacity != 0.75F {
                return false
            }
            window.UpdateTree(0.25)
            for tick in 0 ... 120 {
                window.UpdateTree(1.0 / 64.0)
            }
            return cell.Builds == 1 && cell.Number.Value == 0.25
            && cell.Handle.AttachedNode()!!.Opacity == 0.25F
        } finally {
            window.Close()
        }
    }

    @Fact
    public func InfinitePaintSkipsClippedTicksAndResumesPhaseContract() -> UiTestThread.Check(
        check_InfinitePaintSkipsClippedTicksAndResumesPhaseContract
    )

    private func check_InfinitePaintSkipsClippedTicksAndResumesPhaseContract() bool {
        let cell = PaintVisibilityCell(true)
        let window = Window{Root: cell, Size: LayoutSize(240, 160),}
        try {
            window.UpdateTree()
            let first = cell.Scroll.AttachedNode()!!.Children[0].Children[0].Children[0]
            if Math.Abs(first.Opacity - 0.5F) > 0.000001F {
                return false
            }
            window.UpdateTree(0.25)
            if Math.Abs(cell.Values[0].Value - 1.0) > 0.000001 || !window.PaintMotionPump.Active {
                return false
            }
            if !cell.Scroll.JumpTo(0.0, 200.0) {
                return false
            }
            window.UpdateTree(1.0)
            window.markFrameRendered()
            let samples = cell.Loops[0].Samples
            let builds = cell.Builds
            window.UpdateTree(3.0, 0.0)
            if cell.Loops[0].Samples != samples || window.PaintMotionPump.Active
            || window.RenderPending() || cell.Builds != builds {
                return false
            }
            if !cell.Scroll.JumpTo(0.0, 0.0) {
                return false
            }
            window.UpdateTree(0.25, 0.0)
            window.UpdateTree()
            if !window.PaintMotionPump.Active || cell.Loops[0].Samples == samples
            || Math.Abs(cell.Values[0].Value - 0.5) > 0.000001 || cell.Builds != builds {
                return false
            }
            window.Size = LayoutSize(5, window.Size.Height)
            window.UpdateTree()
            if window.PaintMotionPump.Active {
                return false
            }
            var completions = 0
            cell.Values[0].Completed += reason -> {
                if reason == MotionCompletionReason.Finished {
                    completions++
                }
            }
            cell.Values[0].To(1.0, Motion.Tween(TimeSpan.FromMilliseconds(500.0)))
            window.UpdateTree(0.25)
            if completions != 0 {
                return false
            }
            window.UpdateTree(0.25)
            if completions != 1 || cell.Values[0].IsRunning || window.PaintMotionPump.Active {
                return false
            }
            window.PaintMotionPump.ReducedMotion = true
            window.UpdateTree()
            for value in cell.Values {
                if value.IsRunning {
                    return false
                }
            }
            return !window.PaintMotionPump.Active
        } finally {
            window.Close()
        }
    }

    @Fact
    public func InfinitePaintKeepsSharedVisibleTargetContract() -> UiTestThread.Check(
        check_InfinitePaintKeepsSharedVisibleTargetContract
    )

    private func check_InfinitePaintKeepsSharedVisibleTargetContract() bool {
        let cell = PaintVisibilityCell(true)
        let window = Window{Root: cell, Size: LayoutSize(240, 160),}
        try {
            window.UpdateTree()
            cell.Shared = true
            cell.RequestRebuild()
            window.UpdateTree()
            if !cell.Scroll.JumpTo(0.0, 200.0) {
                return false
            }
            window.UpdateTree(0.25)
            let samples = cell.Loops[0].Samples
            window.UpdateTree(0.25)
            if !window.PaintMotionPump.Active || cell.Loops[0].Samples <= samples
            || Math.Abs(cell.Values[0].Value - 0.5) > 0.000001 {
                return false
            }
            cell.Bound = false
            cell.Shared = false
            cell.RequestRebuild()
            window.UpdateTree()
            return !window.PaintMotionPump.Active
        } finally {
            window.Close()
        }
    }

    @Fact
    public func ClippedFiniteAndUnmarkedSimulationsKeepTickingContract() -> UiTestThread.Check(
        check_ClippedFiniteAndUnmarkedSimulationsKeepTickingContract
    )

    private func check_ClippedFiniteAndUnmarkedSimulationsKeepTickingContract() bool {
        let cell = PaintVisibilityCell(false)
        let window = Window{Root: cell, Size: LayoutSize(240, 160),}
        var completions = 0
        try {
            window.UpdateTree()
            if !cell.Scroll.JumpTo(0.0, 200.0) {
                return false
            }
            window.UpdateTree()
            let samples = cell.Loops[0].Samples
            window.UpdateTree(0.25)
            if !window.PaintMotionPump.Active || cell.Loops[0].Samples <= samples {
                return false
            }
            for value in cell.Values {
                value.Snap(0.0)
            }
            cell.Values[0].Completed += reason -> {
                if reason == MotionCompletionReason.Finished {
                    completions++
                }
            }
            cell.Values[0].To(1.0, Motion.Tween(TimeSpan.FromMilliseconds(500.0)))
            window.UpdateTree(0.25)
            if completions != 0 || !window.PaintMotionPump.Active {
                return false
            }
            window.UpdateTree(0.25)
            window.UpdateTree(1.0)
            return completions == 1 && !window.PaintMotionPump.Active && cell.Values[0].Value == 1.0
        } finally {
            window.Close()
        }
    }

    private func paint(window Window, compiler VulkanSceneCompiler) bool {
        if !window.RenderPending() {
            return false
        }
        compiler.Compile(window.Tree!!, Color.White, 320.0F, 240.0F)
        window.markFrameRendered()
        return true
    }
}

internal class PaintSlotCell : Cell {
    internal let Lane int32
    internal let Field int32
    internal let Handle ElementHandle = ElementHandle()
    internal let Number Anim[float64]
    internal let Colour Anim[Color]
    internal let Translation Anim[Point]
    internal var Replacement Anim[float64]?
    internal var Builds int32
    internal var Bound bool = true
    internal var Declared float64 = 1.0
    internal var Duration float64
    internal var InheritColor bool

    internal func Animate[TValue](initial TValue) Anim[TValue] -> base.Animate(initial)

    internal init(lane int32, field int32) {
        Lane = lane
        Field = field
        Number = Animate(1.0)
        Colour = Animate(Color.Black)
        Translation = Animate(Point{})
    }

    internal func Start() {
        let tween = Motion.Tween(TimeSpan.FromMilliseconds(1875.0))
        switch Field {
            case 0 {
                Number.To(0.25, tween)
            }
            case 1 {
                Colour.To(Color.Rgb(0, 255, 0), tween)
            }
            case 2 {
                Translation.To(Point{X: 100.0, Y: 50.0}, tween)
            }
            case _ {
                Number.To(2.0, tween)
            }
        }
    }

    protected override func Build() Blob {
        Builds++
        let bound = Lane == 1 && Bound
        return Container{
            Width: 320,
            Height: 240,
            Container{
                Handle: Handle,
                Width: 40,
                Height: 30,
                Opacity: if Lane == 0 && Field == 0 {
                    Number.Value
                } else {
                    Declared
                },
                BackgroundColor: if Lane == 0 && Field == 1 {
                    Colour.Value
                } else {
                    Color.Black
                },
                Transform: Transform{
                    TranslateX: if Lane == 0 && Field == 2 {
                        Translation.Value.X
                    } else {
                        0.0
                    },
                    TranslateY: if Lane == 0 && Field == 2 {
                        Translation.Value.Y
                    } else {
                        0.0
                    },
                    Scale: if Lane == 0 && Field == 3 {
                        Number.Value
                    } else {
                        1.0
                    },
                },
                TransitionDuration: TimeSpan.FromMilliseconds(Duration),
                TransitionEasing: Easing.Linear,
                Animated: AnimatedStyle{
                    Opacity: if bound && Field == 0 {
                        Replacement ?? Number
                    } else {
                        nil
                    },
                    BackgroundColor: if bound && Field == 1 {
                        Colour
                    } else {
                        nil
                    },
                    Color: if InheritColor {
                        Colour
                    } else {
                        nil
                    },
                    Translate: if bound && Field == 2 {
                        Translation
                    } else {
                        nil
                    },
                    Scale: if bound && Field == 3 {
                        Number
                    } else {
                        nil
                    },
                },
                Container{},
                Container{Color: Color.Black},
            },
        }
    }
}

internal class PaintSlotProfile : FrameProfileSink {
    internal var Layouts int32
    public prop Active bool {
        get -> true
    }
    public func BeginPump(recorder FrameRecorder, context FrameTraceContext) { }

    public func Describe() FrameTraceRecord -> FrameTraceRecord{}

    public func Sample(recorder FrameRecorder, force bool, includeShared bool) { }

    public func Record(stage FrameProfileStage, start FrameProfilePoint, end FrameProfilePoint, result int32) {
        if stage == FrameProfileStage.Layout {
            Layouts++
        }
    }

    public func RecordDerived(stage FrameProfileStage, ticks int64, bytes int64) { }
}

internal class PaintSlotSpring : Simulation {
    private let from float64
    private let to float64
    private let velocity float64

    internal init(from float64, to float64, velocity float64) {
        this.from = from
        this.to = to
        this.velocity = velocity
    }

    public override func Position(elapsed TimeSpan) float64 -> if Done(elapsed) {
        to
    } else {
        let t = elapsed.TotalSeconds
        to + ((from - to) * (1.0 + 12.0 * t) + velocity * t) * Math.Exp(-12.0 * t)
    }

    public override func Velocity(elapsed TimeSpan) float64 -> if Done(elapsed) {
        0.0
    } else {
        let t = elapsed.TotalSeconds
        (velocity - 12.0 * ((from - to) * 12.0 + velocity) * t) * Math.Exp(-12.0 * t)
    }

    public override func Done(elapsed TimeSpan) bool -> elapsed.TotalSeconds >= 1.875
}

internal class PaintVisibilityCell : Cell {
    internal let Scroll ElementHandle = ElementHandle{}
    internal let Values[]Anim[float64] = [12]Anim[float64]
    internal let Loops[]PaintVisibilityLoop = [12]PaintVisibilityLoop
    internal var Shared bool
    internal var Bound bool = true
    internal var Builds int32

    internal init(infinite bool) {
        for index in 0 ... 12 {
            Values[index] = Animate(0.5)
            Loops[index] = PaintVisibilityLoop(infinite, float64(index) / 12.0)
        }
    }

    protected override func Build() Blob {
        Builds++
        let indicator = Container{Position: PositionType.Absolute, Left: 10, Top: 20, Width: 24, Height: 24}
        for index in 0 ... 12 {
            if !Values[index].IsRunning {
                let loop = Loops[index]
                Values[index].To(0.5, (from float64, to float64, velocity float64) -> loop)
            }
            let angle = float64(index) / 12.0 * Math.PI * 2.0
            indicator.Children.Add(
                Container{
                    Position: PositionType.Absolute,
                    Left: 10.0 + Math.Cos(angle) * 10.0,
                    Top: 10.0 + Math.Sin(angle) * 10.0,
                    Width: 4,
                    Height: 4,
                    BorderRadius: 2,
                    BackgroundColor: Color.Black,
                    Animated: if Bound {
                        AnimatedStyle{Opacity: Values[index]}
                    } else {
                        nil
                    }
                }
            )
        }
        let root = Container{
            Width: Length.Percent(100),
            Height: Length.Percent(100),
            Container{
                Handle: Scroll,
                Width: 200,
                Height: 100,
                Overflow: Overflow.Scroll,
                Container{Width: 200, Height: 400, indicator},
            },
        }
        if Shared {
            root.Children.Add(
                Container{
                    Position: PositionType.Absolute,
                    Left: 220,
                    Top: 10,
                    Width: 12,
                    Height: 12,
                    BackgroundColor: Color.Black,
                    Animated: AnimatedStyle{Opacity: Values[0]}
                }
            )
        }
        return root
    }
}

internal class PaintVisibilityLoop(infinite bool, offset float64) : Simulation {
    internal var Samples int32
    public override prop IsInfinite bool {
        get -> infinite
    }
    public override func Position(elapsed TimeSpan) float64 {
        Samples++
        return 0.5 + Math.Sin((elapsed.TotalSeconds - offset) * Math.PI * 2.0) * 0.5
    }

    public override func Velocity(elapsed TimeSpan) float64 ->
    Math.PI * Math.Cos((elapsed.TotalSeconds - offset) * Math.PI * 2.0)

    public override func Done(elapsed TimeSpan) bool -> false
}

internal class BorderRadiusPaintSlotCell : Cell {
    internal let BoxHandle ElementHandle = ElementHandle()
    internal let RadiusAnim Anim[Length]
    internal var Builds int32

    internal init() {
        RadiusAnim = Animate(Length.Px(4))
    }

    protected override func Build() Blob {
        Builds++
        return Container{Handle: BoxHandle, Width: 100, Height: 40, Animated: AnimatedStyle{BorderRadius: RadiusAnim}}
    }
}

internal class DashMotionFixtureCell : Cell {
    internal let DashOffsetAnim Anim[float64]
    internal var StrokeWidth float64 = 2.0
    internal var Dashes[]float64 = []float64{4.0, 2.0}

    internal init() {
        DashOffsetAnim = Animate(0.0)
    }

    internal func TriggerRebuild() {
        Rebuild()
    }

    protected override func Build() Blob -> Shape{
        Path: VectorPath.Rect(),
        Width: 80,
        Height: 40,
        Stroke: Stroke.Dashed(Color.White, StrokeWidth, Dashes, 0.0),
        Animated: AnimatedStyle{DashOffset: DashOffsetAnim},
    }
}
