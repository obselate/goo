package GooGallery

import Goo
import System
import System.Collections.Generic

internal data struct MotionChapter(
    Assets GalleryMathAssets?,
    Programs GalleryShaderPrograms?,
    Compact bool,
    Showcase int32,
    Active bool
) { }

class MotionChapterCell : Cell[MotionChapter] {
    shared {
        private let SpeedValues[]float64 = []float64{0.25, 0.50, 1.00, 1.50}
        private let ProfileColors[]Color = []Color{
            rgb(99, 102, 241),
            rgb(87, 177, 188),
            rgb(226, 100, 98),
            rgb(251, 215, 116),
        }
        private let ProfileDetails[]string = []string{
            "Underdamped (Bouncy) · γ = 5.8 /s · ω = 16.5 rad/s",
            "Critically Damped · γ = 11.2 /s · ω = 24.0 rad/s",
            "Overdamped (Viscous) · γ = 15.0 /s · ω = 9.0 rad/s",
            "High Frequency (Stiff) · γ = 18.0 /s · ω = 32.0 rad/s",
        }
        private let AnchorLeft[]float64 = []float64{0.14, 0.86, 0.50, 0.14, 0.86}
        private let AnchorTop[]float64 = []float64{0.18, 0.18, 0.48, 0.78, 0.78}
        private let SegmentNotes[]string = []string{
            "Closed-form damped harmonic oscillator with initial velocity integration.",
            "Real-time coordinate, velocity vector, and settling state telemetry.",
            "Click or toss mid-flight: instantaneous momentum is seamlessly carried over.",
        }
        private let Categories[]string = []string{
            "All Categories",
            "Forms & Inputs",
            "Selection",
            "Buttons",
            "Display & Feedback",
        }
        private let RadioSpecs[]string = []string{
            "Standard Plan (Free)|Community access, 5 projects",
            "Pro Developer ($19/mo)|Unlimited pipelines, priority SLA",
            "Enterprise Dedicated ($99/mo)|Custom hardware, air-gapped nodes",
        }
        private let SwitchSpecs[]string = []string{
            "Auto-save revisions|Persist changes instantly|Auto-save|1",
            "Hardware acceleration|Vulkan pipeline rasterization|Hardware Accel|1",
            "Telemetry diagnostics|Anonymous performance traces|Telemetry|0",
        }
        private let OffTrack Color = rgb(39, 39, 42)
        private let HoverDark Color = rgb(31, 31, 35)
        private let InputBg Color = rgba(20, 20, 26, 230)
        private let CardInnerBg Color = rgba(26, 26, 33, 204)
    }

    protected override func PropsChanged(previous MotionChapter) {
        Assets = Props.Assets
        Programs = Props.Programs
        Compact = Props.Compact
        let changed = showcase != Props.Showcase || active != Props.Active
        showcase = Props.Showcase
        active = Props.Active
        if changed {
            updateMotionActivity()
        }
    }

    /// Gets or sets the pre-generated mathematical vector and image assets.
    public var Assets GalleryMathAssets?
    /// Gets or sets the compiled shader program suite.
    public var Programs GalleryShaderPrograms?
    /// Gets or sets whether this chapter uses compact single-column sizing.
    public var Compact bool
    internal prop Active bool {
        get -> active
        set {
            if active == value {
                return
            }
            active = value
            updateMotionActivity()
            Rebuild()
        }
    }
    internal prop Showcase int32 {
        get -> showcase
        set {
            if showcase == value {
                return
            }
            showcase = value
            updateMotionActivity()
            Rebuild()
        }
    }

    private var active bool
    private var showcase int32
    private let puckPos Anim[Point]
    private let puckScale Anim[float64]
    private let puckColor Anim[Color]
    private var activeProfile int32
    private var activeSpeed int32 = 2
    private var dragMode int32
    private var downPos Point = Point{X: 380, Y: 298}
    private var lastMovePt Point = Point{X: 380, Y: 298}
    private var lastMoveTick int64
    private var fling Point
    private var targetAnchor int32 = 2
    private var lastTrackedPos Point = Point{X: 380, Y: 298}
    private var lastTrackedTick int64 = Environment.TickCount64
    private var vel Point
    private let arenaHandle ElementHandle = ElementHandle{}
    private var switchOn bool
    private let switchThumbX Anim[float64]
    private let switchTrackColor Anim[Color]
    private let switchScale Anim[float64]
    private var selectedSegment int32
    private let segmentPillX Anim[float64]
    private var impulseStep int32
    private let sliderTrackHandle ElementHandle = ElementHandle{}
    private var sliderDragging bool
    private var compCategory int32
    private var inputHandleText string = "@goo_developer"
    private var searchFilterText string = "Vulkan Pipeline"
    private var stepperCount int32 = 4
    private let swOn[]bool = []bool{true, true, false}
    private let swThumb[]Anim[float64] = [3]Anim[float64]
    private let swTrack[]Anim[Color] = [3]Anim[Color]
    private let checks[]bool = []bool{true, true}
    private var selectedRadio int32 = 1
    private var selectedView int32
    private var sliderValue float64 = 75.0
    private var progressValue float64 = 68.0
    private var isFollowing bool
    private var showAlert bool = true
    private var accordionOpen bool
    private var toastText string = "Ready"

    public init() {
        puckPos = Animate(Point{X: 380, Y: 298})
        puckScale = Animate(1.0)
        puckColor = Animate(GalleryTheme.Accent)
        switchThumbX = Animate(3.0)
        switchTrackColor = Animate(OffTrack)
        switchScale = Animate(1.0)
        segmentPillX = Animate(0.0)
        for i in 0 ... 3 {
            swThumb[i] = Animate(swOn[i]? 23.0 : 3.0)
            swTrack[i] = Animate(swOn[i]? GalleryTheme.Accent : OffTrack)
        }
    }

    private func setToast(msg string) {
        toastText = msg
        Rebuild()
    }

    private func updateMotionActivity() {
        if active && showcase == 0 {
            applySpeed(activeSpeed)
            return
        }
        Motion.TimeScale = 1.0
        if !active {
            puckPos.Snap(puckPos.Value)
            puckScale.Snap(puckScale.Value)
        }
    }

    private func applySpeed(index int32) {
        activeSpeed = index
        Motion.TimeScale = SpeedValues[Math.Clamp(index, 0, 3)]
        Rebuild()
    }

    private func springSpec(s float64, t float64, v float64) Simulation -> switch activeProfile {
        case 0: GalleryBouncySpringSpec(s, t, v)
        case 1: GallerySnappySpringSpec(s, t, v)
        case 2: GalleryViscousSpringSpec(s, t, v)
        default: GalleryStiffSpringSpec(s, t, v)
    }

    private func arenaSize()(float64, float64) {
        let b = arenaHandle.BorderBox
        return (
            b.Width > 50.0 ? b.Width : (Compact ? 400.0 : 760.0),
            b.Height > 50.0 ? b.Height : (Compact ? 320.0 : 620.0)
        )
    }

    private func anchorPt(index int32) Point {
        let (w, h) = arenaSize()
        let i = Math.Clamp(index, 0, 4)
        return Point{X: w * AnchorLeft[i], Y: h * AnchorTop[i]}
    }

    private func clampArena(p Point) Point {
        let (w, h) = arenaSize()
        return Point{
            X: Math.Clamp(p.X, 28.0, Math.Max(w - 28.0, 32.0)),
            Y: Math.Clamp(p.Y, 28.0, Math.Max(h - 40.0, 32.0)),
        }
    }

    private func moveToAnchor(index int32) {
        targetAnchor = index
        puckPos.To(anchorPt(index), springSpec)
        puckScale.To(1.14, GallerySnappySpringSpec)
        Rebuild()
    }

    private func setProfile(profile int32) {
        activeProfile = profile
        puckColor.To(ProfileColors[Math.Clamp(profile, 0, 3)], GallerySnappySpringSpec)
        if targetAnchor < 0 {
            var best = 2
            var bestD = Double.MaxValue
            let p = puckPos.Value
            for i in 0 ... 5 {
                let a = anchorPt(i)
                let d = (a.X - p.X) * (a.X - p.X) + (a.Y - p.Y) * (a.Y - p.Y)
                if d < bestD {
                    bestD = d
                    best = i
                }
            }
            targetAnchor = best
        }
        puckPos.To(anchorPt(targetAnchor), springSpec)
        Rebuild()
    }

    private func fireImpulse(dx float64, dy float64) {
        let cur = puckPos.Value
        let (w, h) = arenaSize()
        targetAnchor = -1
        puckPos.To(
            clampArena(Point{X: cur.X + dx * w * 0.28, Y: cur.Y + dy * h * 0.28}),
            MotionVelocity.Components(dx * 650.0, dy * 650.0),
            springSpec
        )
        Rebuild()
    }

    private func onArenaDown(e PointerEvent) {
        e.Capture()
        e.PreventDefault()
        dragMode = 1
        downPos = e.Position
        lastMovePt = e.Position
        lastMoveTick = Environment.TickCount64
        fling = Point{}
    }

    private func onArenaMove(e PointerEvent) {
        if dragMode == 0 {
            return
        }
        let dx = e.Position.X - downPos.X
        let dy = e.Position.Y - downPos.Y
        if dragMode == 1 && dx * dx + dy * dy > 36.0 {
            dragMode = 2
            targetAnchor = -1
            puckScale.To(1.18, GallerySnappySpringSpec)
        }
        if dragMode != 2 {
            return
        }
        let now = Environment.TickCount64
        let dt = Math.Max(float64(now - lastMoveTick) / 1000.0, 0.004)
        fling = Point{
            X: (e.Position.X - lastMovePt.X) / dt * 0.7 + fling.X * 0.3,
            Y: (e.Position.Y - lastMovePt.Y) / dt * 0.7 + fling.Y * 0.3,
        }
        lastMovePt = e.Position
        lastMoveTick = now
        puckPos.Snap(clampArena(e.Position))
        Rebuild()
    }

    private func onArenaUp(e PointerEvent) {
        if dragMode == 0 {
            return
        }
        let wasDrag = dragMode == 2
        e.ReleaseCapture()
        dragMode = 0
        puckScale.To(1.0, GalleryBouncySpringSpec)
        if !wasDrag {
            targetAnchor = -1
            puckPos.To(clampArena(e.Position), springSpec)
            Rebuild()
            return
        }
        if Environment.TickCount64 - lastMoveTick > 50 {
            fling = Point{}
        }
        if Math.Sqrt(fling.X * fling.X + fling.Y * fling.Y) > 140.0 {
            let cur = puckPos.Value
            puckPos.To(
                clampArena(Point{X: cur.X + fling.X * 0.22, Y: cur.Y + fling.Y * 0.22}),
                MotionVelocity.Components(fling.X, fling.Y),
                springSpec
            )
        } else {
            var snapped = false
            for i in 0 ... 5 {
                let a = anchorPt(i)
                let dx = a.X - puckPos.Value.X
                let dy = a.Y - puckPos.Value.Y
                if dx * dx + dy * dy < 1296.0 {
                    targetAnchor = i
                    puckPos.To(a, springSpec)
                    snapped = true
                    break
                }
            }
            if !snapped {
                targetAnchor = -1
                puckPos.To(puckPos.Value, springSpec)
            }
        }
        fling = Point{}
        Rebuild()
    }

    private func txt(s string, sz float64, c Color, w int32 = 400) Text -> GalleryTheme.Txt(s, sz, c, w)

    private func actBtn(lbl string, on bool, fn Action) Button ->
    GalleryTheme.ChoiceBtn(lbl, on, fn, activeScale: true)

    private func sidePanel(gap float64, pad float64, items List[Blob]) Column -> Column{
        Width: pct(100),
        Padding: pad,
        BackgroundColor: GalleryTheme.SurfaceRaised,
        BorderWidth: 1,
        BorderColor: GalleryTheme.Border,
        BorderRadius: 8,
        Gap: gap,
        Children: items,
    }

    private func switchTrack(
        w float64,
        h float64,
        r float64,
        thumb float64,
        thumbR float64,
        track Color,
        x float64,
        scale float64,
        border bool,
        fn Action
    ) Container -> Container{
        Width: w,
        Height: h,
        BorderRadius: r,
        BackgroundColor: track,
        BorderWidth: border ? 1 : 0,
        BorderColor: track,
        Position: PositionType.Relative,
        Cursor: Cursor.Pointer,
        Focusable: true,
        OnClick: fn,
        Container{
            Position: PositionType.Absolute,
            Left: x,
            Top: 3,
            Width: thumb,
            Height: thumb,
            BorderRadius: thumbR,
            BackgroundColor: GalleryTheme.White,
            Transform: Transform{Scale: scale},
        },
    }

    private func buildPhysicsLab() Blob {
        let optRow = (title string, names string, activeIdx int32, onPick Action[int32]) -> {
            let items = List[Blob](){txt(title, 10, GalleryTheme.InkSubtle, 700)}
            let arr = names.Split(' ')
            for i in 0 ... arr.Length {
                let idx = i
                items.Add(actBtn(arr[idx], activeIdx == idx, () -> onPick(idx)))
            }
            return Row{Gap: 6, AlignItems: AlignItems.Center, Children: items}
        }
        let anchorNames = "NW NE CTR SW SE".Split(' ')
        let arenaItems = List[Blob]()
        for i in 0 ... 5 {
            let idx = i
            let isT = targetAnchor == idx
            arenaItems.Add(
                Container{
                    Key: "anchor-$idx",
                    Position: PositionType.Absolute,
                    Left: pct(AnchorLeft[idx] * 100.0),
                    Top: pct(AnchorTop[idx] * 100.0),
                    Width: 32,
                    Height: 32,
                    BorderRadius: 16,
                    BorderWidth: 1,
                    BorderColor: isT ? GalleryTheme.Accent : rgb(50, 50, 56),
                    BackgroundColor: isT ? rgba(99, 102, 242, 56) : rgba(31, 31, 38, 153),
                    Transform: Transform{TranslateX: -16, TranslateY: -16},
                    AlignItems: AlignItems.Center,
                    JustifyContent: JustifyContent.Center,
                    Cursor: Cursor.Pointer,
                    Focusable: true,
                    TransitionDuration: TimeSpan.FromMilliseconds(120),
                    TransitionProperties: []TransitionProperty{
                        TransitionProperty.Transform,
                        TransitionProperty.BorderColor,
                        TransitionProperty.BackgroundColor,
                    },
                    HoverStyle: Style{
                        BorderColor: GalleryTheme.AccentStrong,
                        Transform: Transform{TranslateX: -16, TranslateY: -16, Scale: 1.12},
                    },
                    OnPointerDown: (e PointerEvent) -> {
                        e.StopPropagation()
                        e.PreventDefault()
                        moveToAnchor(idx)
                    },
                    OnClick: () -> moveToAnchor(idx),
                    txt(anchorNames[idx], 9, isT ? GalleryTheme.AccentStrong : GalleryTheme.InkSubtle, 700),
                }
            )
        }
        let p = puckPos.Value
        let pc = puckColor.Value
        arenaItems.Add(
            Container{
                Key: "physics-puck",
                Position: PositionType.Absolute,
                Left: p.X,
                Top: p.Y,
                Width: 48,
                Height: 48,
                BorderRadius: 24,
                BorderWidth: 2,
                BorderColor: pc,
                BackgroundColor: pc.WithOpacity(0.28),
                Transform: Transform{TranslateX: -24, TranslateY: -24, Scale: puckScale.Value},
                AlignItems: AlignItems.Center,
                JustifyContent: JustifyContent.Center,
                Cursor: Cursor.Move,
                Container{Width: 16, Height: 16, BorderRadius: 8, BackgroundColor: pc},
            }
        )
        let speed = Math.Sqrt(vel.X * vel.X + vel.Y * vel.Y)
        let running = puckPos.IsRunning || dragMode == 2
        let pill = centerBox(
            Length.Auto,
            18,
            running ? rgba(46, 115, 64, 89) : rgba(51, 51, 64, 89),
            txt(running ? "● ACTIVE SIM" : "○ SETTLED", 9, running ? rgb(87, 188, 120) : GalleryTheme.InkSubtle, 700),
            r: 4,
            border: running ? rgb(87, 188, 120) : GalleryTheme.Border
        )
        pill.Padding = hEdges(6)
        let tabBtns = List[Blob]()
        let segNames = "Physics Telemetry Retarget".Split(' ')
        for i in 0 ... 3 {
            let idx = i
            let sel = selectedSegment == idx
            tabBtns.Add(
                GalleryTheme.ClickBtn(
                    Color.Transparent,
                    Color.Transparent,
                    () -> {
                        selectedSegment = idx
                        segmentPillX.To(float64(idx) * 72.0, GalleryBouncySpringSpec)
                        Rebuild()
                    },
                    txt(segNames[idx], 11, sel ? GalleryTheme.Ink : GalleryTheme.InkMuted, sel ? 700 : 500),
                    radius: 0,
                    width: 72,
                    height: 26
                )
            )
        }
        let fire = GalleryTheme.ClickBtn(
            GalleryTheme.Accent,
            GalleryTheme.AccentStrong,
            () -> {
                impulseStep = (impulseStep + 1) % 4
                fireImpulse(
                    impulseStep == 0 || impulseStep == 3 ? 1.0 : -1.0,
                    impulseStep == 0 || impulseStep == 2 ? -1.0 : 1.0
                )
            },
            Text{
                Content: "⚡ FIRE 2D IMPULSE",
                FontSize: 11,
                FontWeight: 700,
                LetterSpacing: 0.5,
                Color: GalleryTheme.White,
            },
            border: GalleryTheme.AccentStrong,
            radius: 6,
            height: 28
        )
        fire.Width = pct(100)
        let dirs = List[Blob]()
        let arrows = "↖ ↗ ↙ ↘".Split(' ')
        for i in 0 ... 4 {
            let k = i
            dirs.Add(actBtn(arrows[k], false, () -> fireImpulse(k % 2 == 0 ? -1.0 : 1.0, k < 2 ? -1.0 : 1.0)))
        }
        let panelW Length = 280
        let zero Length = 0
        return Container{
            Width: pct(100),
            Height: pct(100),
            FlexGrow: 1,
            FlexShrink: 1,
            MinHeight: 0,
            MinWidth: 0,
            FlexDirection: Compact ? FlexDirection.Column : FlexDirection.Row,
            Gap: 14,
            Column{
                Height: pct(100),
                FlexGrow: 1,
                FlexShrink: 1,
                MinWidth: 0,
                MinHeight: 0,
                Gap: 8,
                betweenRow(
                    optRow("PRESET:", "Bouncy Snappy Viscous Stiff", activeProfile, setProfile),
                    optRow("SPEED:", "0.25x 0.5x 1.0x 1.5x", activeSpeed, applySpeed)
                ),
                Container{
                    Handle: arenaHandle,
                    FlexGrow: 1,
                    FlexShrink: 1,
                    MinWidth: 0,
                    MinHeight: 0,
                    Position: PositionType.Relative,
                    BackgroundColor: rgb(15, 17, 21),
                    BorderRadius: 8,
                    Overflow: Overflow.Hidden,
                    Cursor: Cursor.Crosshair,
                    OnPointerDown: onArenaDown,
                    OnPointerMove: onArenaMove,
                    OnPointerUp: onArenaUp,
                    OnPointerCancel: onArenaUp,
                    Container{Width: pct(100), Height: pct(100), Position: PositionType.Relative, Children: arenaItems},
                    Container{
                        Position: PositionType.Absolute,
                        Left: 0,
                        Right: 0,
                        Bottom: 0,
                        Row{
                            Width: pct(100),
                            Height: 30,
                            Padding: hEdges(12),
                            BackgroundColor: rgba(15, 18, 23, 230),
                            BorderWidth: Edges{Top: 1},
                            BorderColor: GalleryTheme.Border,
                            AlignItems: AlignItems.Center,
                            JustifyContent: JustifyContent.SpaceBetween,
                            Cursor: Cursor.Default,
                            OnPointerDown: (e PointerEvent) -> {
                                e.StopPropagation()
                                e.PreventDefault()
                            },
                            Row{
                                Gap: 14,
                                txt(
                                    "POS: ${p.X.ToString("F0")}, ${p.Y.ToString("F0")}",
                                    10,
                                    GalleryTheme.InkMuted,
                                    600
                                ),
                                txt(
                                    "VEL: ${vel.X.ToString("F0")}, ${vel.Y.ToString("F0")} px/s",
                                    10,
                                    GalleryTheme.InkMuted,
                                    600
                                ),
                                txt(
                                    "|V|: ${speed.ToString("F0")} px/s",
                                    10,
                                    speed > 80.0 ? GalleryTheme.AccentStrong : GalleryTheme.InkSubtle,
                                    700
                                ),
                            },
                            pill,
                        },
                    },
                    Container{
                        Position: PositionType.Absolute,
                        Left: 1,
                        Top: 1,
                        Right: 1,
                        Bottom: 1,
                        BorderWidth: 1,
                        BorderColor: GalleryTheme.Border,
                        BorderRadius: 7,
                        HitTestSelf: false,
                    },
                },
            },
            Column{
                Width: Compact ? pct(100) : panelW,
                MinWidth: Compact ? zero : panelW,
                FlexShrink: 0,
                FlexGrow: 1,
                MinHeight: 0,
                Gap: 8,
                Row{
                    Width: pct(100),
                    Padding: 10,
                    BackgroundColor: GalleryTheme.SurfaceRaised,
                    BorderWidth: 1,
                    BorderColor: GalleryTheme.Border,
                    BorderRadius: 8,
                    AlignItems: AlignItems.Center,
                    JustifyContent: JustifyContent.SpaceBetween,
                    Column{
                        Gap: 2,
                        txt("Spring Toggle", 12, GalleryTheme.Ink, 600),
                        txt("Elastic overshoot & chromatic track", 10, GalleryTheme.InkMuted),
                    },
                    switchTrack(
                        52,
                        28,
                        14,
                        22,
                        11,
                        switchTrackColor.Value,
                        switchThumbX.Value,
                        switchScale.Value,
                        false,
                        () -> {
                            switchOn = !switchOn
                            switchThumbX.To(switchOn ? 25.0 : 3.0, GalleryBouncySpringSpec)
                            switchTrackColor.To(switchOn ? GalleryTheme.Accent : OffTrack, GallerySnappySpringSpec)
                            switchScale.To(1.22, GalleryBouncySpringSpec)
                            Rebuild()
                        }
                    ),
                },
                sidePanel(
                    8,
                    10,
                    List[Blob](){
                        betweenRow(
                            txt("Segmented Indicator", 12, GalleryTheme.Ink, 600),
                            txt("Gliding pill", 10, GalleryTheme.InkMuted)
                        ),
                        Row{
                            Position: PositionType.Relative,
                            Height: 28,
                            BackgroundColor: GalleryTheme.Surface,
                            BorderRadius: 6,
                            BorderWidth: 1,
                            BorderColor: GalleryTheme.Border,
                            Container{
                                Position: PositionType.Absolute,
                                Left: segmentPillX.Value,
                                Top: 1,
                                Width: 72,
                                Height: 24,
                                BorderRadius: 5,
                                BackgroundColor: GalleryTheme.AccentMuted,
                                BorderWidth: 1,
                                BorderColor: GalleryTheme.Accent,
                            },
                            Row{Children: tabBtns},
                        },
                        Text{
                            Content: SegmentNotes[Math.Clamp(selectedSegment, 0, 2)],
                            FontSize: 10,
                            Color: GalleryTheme.InkSubtle,
                            LineHeight: 1.3,
                        },
                    }
                ),
                sidePanel(
                    6,
                    10,
                    List[Blob](){
                        betweenRow(
                            txt("Harmonic Dynamics", 12, GalleryTheme.Ink, 600),
                            actBtn(
                                "↺ Step",
                                false,
                                () -> {
                                    let cur = puckPos.Value
                                    let (w, _) = arenaSize()
                                    puckPos.To(
                                        clampArena(Point{X: cur.X + (cur.X < w * 0.5 ? 80.0 : -80.0), Y: cur.Y}),
                                        springSpec
                                    )
                                    Rebuild()
                                }
                            )
                        ),
                        txt(ProfileDetails[Math.Clamp(activeProfile, 0, 3)], 10, GalleryTheme.AccentStrong, 600),
                        txt("x(t) = target + e^(-γt) [A·cos(ωt) + B·sin(ωt)]", 9, GalleryTheme.InkSubtle, 500),
                    }
                ),
                sidePanel(
                    6,
                    8,
                    List[Blob](){
                        betweenRow(
                            txt("Elastic Momentum", 11, GalleryTheme.Ink, 600),
                            Row{FontFamily: GalleryTheme.GalleryFontFamily, Gap: 4, Children: dirs}
                        ),
                        fire,
                    }
                ),
            },
        }
    }

    private func setSwitch(i int32, on bool) {
        swOn[i] = on
        swThumb[i].To(on ? 23.0 : 3.0, GalleryPosterReflowSpec)
        swTrack[i].To(on ? GalleryTheme.Accent : OffTrack, GalleryPosterReflowSpec)
    }

    private func smallPreset(lbl string, fn Action) Button -> GalleryTheme.ClickBtn(
        rgba(41, 41, 51, 204),
        GalleryTheme.HoverSurface,
        fn,
        txt(lbl, 9, GalleryTheme.InkMuted, 600),
        border: GalleryTheme.Border,
        hoverBorder: GalleryTheme.BorderStrong,
        radius: 2,
        height: 18,
        padX: 6
    )

    private func compTextInput(
        key string,
        label string,
        value string,
        placeholder string,
        onType Action[string],
        onClear Action,
        onSet Action[string],
        presets[]string
    ) Column {
        let pLabels = "@dev @wayland @gsharp".Split(' ')
        let presetRow = List[Blob](){txt("Presets:", 9, GalleryTheme.InkSubtle)}
        for i in 0 ... 3 {
            let k = i
            presetRow.Add(smallPreset(pLabels[k], () -> onSet(presets[k])))
        }
        return Column{
            Gap: 4,
            betweenRow(
                txt(label, 10, GalleryTheme.InkSubtle, 600),
                txt("${value.Length} chars", 9, GalleryTheme.InkSubtle)
            ),
            Row{
                AlignItems: AlignItems.Center,
                Gap: 6,
                TextEntry{
                    Key: key,
                    Value: value,
                    Placeholder: placeholder,
                    FlexGrow: 1,
                    FlexShrink: 1,
                    Height: 32,
                    Padding: hEdges(10),
                    FontSize: 11,
                    FontWeight: 500,
                    Color: GalleryTheme.Ink,
                    BackgroundColor: InputBg,
                    BorderRadius: 4,
                    BorderWidth: 1,
                    BorderColor: GalleryTheme.BorderStrong,
                    SelectionColor: GalleryTheme.Accent,
                    TransitionDuration: GalleryTheme.FastTransition,
                    FocusStyle: Style{BorderColor: GalleryTheme.AccentStrong},
                    OnChange: onType,
                },
                if value.Length > 0 {
                    Container{
                        Key: "$key-clear-slot",
                        GalleryTheme.ClickBtn(
                            rgba(36, 36, 46, 204),
                            GalleryTheme.HoverSurface,
                            onClear,
                            GalleryTheme.Icon(GalleryTheme.IconClose, 15, GalleryTheme.InkSubtle),
                            border: GalleryTheme.BorderStrong,
                            width: 28,
                            height: 32
                        ),
                    }
                } else {
                    Container{Key: "$key-clear-slot"}
                },
            },
            Row{Gap: 4, AlignItems: AlignItems.Center, Children: presetRow},
        }
    }

    private func buildFeedbackCard() List[Blob] {
        let p = Math.Clamp(sliderValue, 0.0, 100.0)
        let presets = List[Blob]()
        for v in[]float64{25, 50, 75, 100} {
            let target = v
            presets.Add(
                smallPreset(
                    "${target.ToString("F0")}%",
                    () -> {
                        sliderValue = target
                        setToast("Scale set to ${target.ToString("F0")}%")
                    }
                )
            )
        }
        let updateS = (e PointerEvent) -> {
            let w = sliderTrackHandle.BorderBox.Width
            if w <= 0.0 {
                return
            }
            sliderValue = Math.Round(Math.Clamp(e.Position.X / w, 0.0, 1.0) * 100.0)
            setToast("Scale set to ${sliderValue.ToString("F0")}%")
        }
        let endDrag = (e PointerEvent) -> {
            e.ReleaseCapture()
            sliderDragging = false
        }
        let thumb = centerBox(
            28,
            28,
            Color.Transparent,
            centerBox(
                16,
                16,
                GalleryTheme.Accent,
                Container{Width: 14, Height: 14, BorderRadius: 3, BackgroundColor: GalleryTheme.White},
                r: 4
            )
        )
        thumb.Position = PositionType.Absolute
        thumb.Left = pct(p)
        thumb.Top = 0
        thumb.Transform = Transform{TranslateX: -14}
        let pr = Math.Clamp(progressValue, 0.0, 100.0)
        let onDismiss = () -> {
            showAlert = !showAlert
            setToast(showAlert ? "Restored banner" : "Dismissed banner")
        }
        let alertL Blob = showAlert
        ? iconRow(
            GalleryTheme.IconInfo,
            16,
            rgb(140, 210, 255),
            "Vulkan swapchain initialized at 144 Hz with zero mailbox latency.",
            10,
            GalleryTheme.Ink,
            500,
            8
        )
        : txt("Alert dismissed.", 10, GalleryTheme.InkSubtle)
        let alertR Blob = showAlert
        ? GalleryTheme.ClickBtn(
            Color.Transparent,
            GalleryTheme.HoverSurface,
            onDismiss,
            GalleryTheme.Icon(GalleryTheme.IconClose, 15, GalleryTheme.InkMuted),
            radius: 2,
            width: 20,
            height: 20
        )
        : GalleryTheme.ClickBtn(
            Color.Transparent,
            HoverDark,
            onDismiss,
            txt("Undo / Restore", 10, GalleryTheme.AccentStrong, 600),
            radius: 0
        )
        let head = betweenRow(
            txt("System Architecture & Pipeline", 11, GalleryTheme.Ink, 600),
            iconRow(
                accordionOpen ? GalleryTheme.IconExpandLess : GalleryTheme.IconExpandMore,
                15,
                GalleryTheme.AccentStrong,
                accordionOpen ? "Hide" : "Expand",
                10,
                GalleryTheme.AccentStrong
            )
        )
        head.Width = pct(100)
        let toggle = GalleryTheme.ClickBtn(
            Color.Transparent,
            HoverDark,
            () -> {
                accordionOpen = !accordionOpen
                setToast(accordionOpen ? "Expanded disclosure" : "Collapsed disclosure")
            },
            head,
            radius: 0,
            pad: 10
        )
        toggle.Width = pct(100)
        let arch = []string{
            "Architecture: Goo Declarative Retained Layout System",
            "Layout Engine: Goo Internal Flex Layout (Auto-Reflow)",
            "Rasterizer: Vulkan Native Shader Pipelines",
            "Component Paradigm: Single-pass declarative Blob tree reconciler",
        }
        let archItems = List[Blob]()
        for i in 0 ... 4 {
            archItems.Add(txt(arch[i], 10, i == 3 ? GalleryTheme.AccentStrong : GalleryTheme.InkMuted))
        }
        return List[Blob](){
            Column{
                Gap: 6,
                betweenRow(
                    txt("Render Viewport Scale", 11, GalleryTheme.Ink, 600),
                    txt("${p.ToString("F0")}%", 11, GalleryTheme.AccentStrong, 700)
                ),
                Container{
                    Handle: sliderTrackHandle,
                    Focusable: true,
                    Cursor: Cursor.Pointer,
                    Height: 28,
                    Position: PositionType.Relative,
                    JustifyContent: JustifyContent.Center,
                    OnPointerDown: (e PointerEvent) -> {
                        e.Capture()
                        e.PreventDefault()
                        sliderDragging = true
                        updateS(e)
                    },
                    OnPointerMove: (e PointerEvent) -> {
                        if sliderDragging {
                            updateS(e)
                        }
                    },
                    OnPointerUp: endDrag,
                    OnPointerCancel: endDrag,
                    Container{
                        Width: pct(100),
                        Height: 6,
                        BorderRadius: 2,
                        BackgroundColor: rgba(46, 46, 56, 230),
                        Position: PositionType.Relative,
                        Container{Width: pct(p), Height: 6, BorderRadius: 2, BackgroundColor: GalleryTheme.Accent},
                    },
                    thumb,
                },
                Row{JustifyContent: JustifyContent.SpaceBetween, Children: presets},
            },
            Column{
                Gap: 6,
                betweenRow(
                    txt("Sync Asset Cache", 11, GalleryTheme.Ink, 600),
                    txt("${pr.ToString("F0")}% Complete", 10, rgb(140, 210, 240), 700)
                ),
                Container{
                    Width: pct(100),
                    Height: 8,
                    BorderRadius: 2,
                    BackgroundColor: rgba(38, 38, 46, 230),
                    Container{Width: pct(pr), Height: 8, BorderRadius: 2, BackgroundColor: rgb(56, 189, 248)},
                },
                GalleryTheme.ClickBtn(
                    rgba(46, 51, 71, 204),
                    rgb(40, 42, 54),
                    () -> {
                        progressValue = progressValue >= 100.0 ? 15.0 : progressValue + 15.0
                        setToast("Progress: ${progressValue.ToString("F0")}%")
                    },
                    iconRow(
                        GalleryTheme.IconBolt,
                        14,
                        GalleryTheme.Ink,
                        "Advance progress (+15%)",
                        10,
                        GalleryTheme.Ink,
                        gap: 5
                    ),
                    border: GalleryTheme.BorderStrong,
                    hoverBorder: GalleryTheme.AccentStrong,
                    height: 24
                ),
            },
            Row{
                Padding: showAlert ? 10 : 8,
                BorderRadius: 6,
                BorderWidth: 1,
                BorderColor: showAlert ? rgba(64, 102, 217, 153) : GalleryTheme.Border,
                BackgroundColor: showAlert ? rgba(31, 46, 89, 115) : rgba(26, 26, 33, 128),
                AlignItems: AlignItems.Center,
                JustifyContent: JustifyContent.SpaceBetween,
                alertL,
                alertR,
            },
            Column{
                BorderRadius: 6,
                BorderWidth: 1,
                BorderColor: GalleryTheme.Border,
                BackgroundColor: CardInnerBg,
                toggle,
                if accordionOpen {
                    Column{
                        Padding: 10,
                        BorderWidth: Edges{Top: 1},
                        BorderColor: GalleryTheme.Border,
                        BackgroundColor: rgba(18, 18, 23, 230),
                        Gap: 4,
                        Children: archItems,
                    }
                } else {
                    Container{}
                },
            },
        }
    }

    private func buildComponentGallery() Blob {
        let card = (title string, items List[Blob]) -> Column{
            FlexGrow: 1,
            FlexShrink: 0,
            FlexBasis: pct(48),
            MinWidth: 340,
            Padding: 16,
            BorderRadius: 6,
            BorderWidth: 1,
            BorderColor: GalleryTheme.Border,
            BackgroundColor: GalleryTheme.SurfaceRaised,
            Gap: 12,
            Row{AlignItems: AlignItems.Center, txt(title, 12, GalleryTheme.Ink, 700)},
            Column{Gap: 10, Children: items},
        }
        let cards = List[Blob](){card(
                "Custom scrollbar",
                List[Blob](){Column{
                        Gap: 4,
                        txt("Track + thumb containers", 11, GalleryTheme.Ink, 600),
                        txt("Always visible · reserved gutter · 18 px hit target", 9, GalleryTheme.InkSubtle),
                        txt("Scroll this panel to reveal the styled thumb.", 9, GalleryTheme.InkMuted),
                    },
                }
            ),
        }
        if compCategory == 0 || compCategory == 1 {
            let setH = (v string, m string) -> {
                inputHandleText = v
                setToast(m)
            }
            let setF = (v string, m string) -> {
                searchFilterText = v
                setToast(m)
            }
            let stepBtn = (glyph string, delta int32) -> GalleryTheme.ClickBtn(
                Color.Transparent,
                GalleryTheme.HoverSurface,
                () -> {
                    let next = stepperCount + delta
                    if next >= 1 && next <= 99 {
                        stepperCount = next
                        setToast("Count: $stepperCount")
                    }
                },
                txt(glyph, 14, GalleryTheme.Ink, 700),
                radius: 0,
                width: 28,
                height: 26
            )
            cards.Add(
                card(
                    "Text Inputs & Steppers",
                    List[Blob](){
                        compTextInput(
                            "comp-handle-entry",
                            "User Handle",
                            inputHandleText,
                            "Enter handle...",
                            (v string) -> setH(v, "Typed: " + v),
                            () -> setH("", "Cleared handle"),
                            (v string) -> setH(v, "Selected " + v),
                            []string{"@dev", "@wayland", "@gsharp"}
                        ),
                        compTextInput(
                            "comp-filter-entry",
                            "Filter Query",
                            searchFilterText,
                            "Search components...",
                            (v string) -> setF(v, "Filter: " + v),
                            () -> setF("", "Cleared search"),
                            (v string) -> setF(v, "Filter: " + v),
                            []string{"Button", "Input", "Modal"}
                        ),
                        betweenRow(
                            txt("Batch Instance Count", 11, GalleryTheme.Ink, 600),
                            Row{
                                AlignItems: AlignItems.Center,
                                BorderRadius: 4,
                                BorderWidth: 1,
                                BorderColor: GalleryTheme.BorderStrong,
                                BackgroundColor: InputBg,
                                stepBtn("-", -1),
                                Container{
                                    Width: 32,
                                    Height: 26,
                                    BorderWidth: Edges{Left: 1, Right: 1},
                                    BorderColor: GalleryTheme.Border,
                                    AlignItems: AlignItems.Center,
                                    JustifyContent: JustifyContent.Center,
                                    txt(stepperCount.ToString(), 11, GalleryTheme.AccentStrong, 700),
                                },
                                stepBtn("+", 1),
                            }
                        ),
                    }
                )
            )
        }
        if compCategory == 0 || compCategory == 2 {
            let sel = List[Blob]()
            for i in 0 ... 3 {
                let idx = i
                let p = SwitchSpecs[idx].Split('|')
                sel.Add(
                    betweenRow(
                        Column{Gap: 2, txt(p[0], 11, GalleryTheme.Ink, 600), txt(p[1], 9, GalleryTheme.InkSubtle)},
                        switchTrack(
                            44,
                            24,
                            4,
                            16,
                            2,
                            swTrack[idx].Value,
                            swThumb[idx].Value,
                            1,
                            true,
                            () -> {
                                setSwitch(idx, !swOn[idx])
                                setToast(p[2] + ": " + (swOn[idx]? "ON" : "OFF"))
                            }
                        )
                    )
                )
            }
            let chkSpecs = []string{"Email digest updates|Email digest", "Require two-factor auth|2FA"}
            for i in 0 ... 2 {
                let idx = i
                let p = chkSpecs[idx].Split('|')
                let on = checks[idx]
                let box = centerBox(
                    18,
                    18,
                    on ? GalleryTheme.Accent : rgba(31, 31, 38, 204),
                    on ? GalleryTheme.Icon(GalleryTheme.IconCheck, 13, GalleryTheme.White) : Container{},
                    r: 4,
                    border: on ? GalleryTheme.Accent : GalleryTheme.BorderStrong
                )
                let btn = GalleryTheme.ClickBtn(
                    Color.Transparent,
                    HoverDark,
                    () -> {
                        checks[idx] = !checks[idx]
                        setToast("${p[1]}: ${checks[idx]}")
                    },
                    Row{
                        AlignItems: AlignItems.Center,
                        Gap: 8,
                        box,
                        txt(p[0], 11, on ? GalleryTheme.Ink : GalleryTheme.InkMuted, on ? 600 : 450),
                    },
                    radius: 3,
                    pad: 4
                )
                btn.AlignItems = AlignItems.Start
                sel.Add(btn)
            }
            for i in 0 ... 3 {
                let idx = i
                let s = selectedRadio == idx
                let p = RadioSpecs[idx].Split('|')
                let btn = GalleryTheme.ClickBtn(
                    s ? GalleryTheme.AccentMuted : Color.Transparent,
                    s ? GalleryTheme.AccentMuted : HoverDark,
                    () -> {
                        selectedRadio = idx
                        setToast("Selected tier: $idx")
                    },
                    Column{
                        Gap: 1,
                        txt(p[0], 11, s ? GalleryTheme.Ink : GalleryTheme.InkMuted, s ? 700 : 500),
                        txt(p[1], 9, GalleryTheme.InkSubtle),
                    },
                    border: s ? GalleryTheme.AccentStrong : GalleryTheme.Border,
                    hoverBorder: s ? GalleryTheme.AccentStrong : GalleryTheme.BorderStrong,
                    radius: 3,
                    pad: 8
                )
                btn.Width = pct(100)
                btn.AlignItems = AlignItems.Start
                sel.Add(btn)
            }
            cards.Add(card("Switches, checks & radios", sel))
        }
        if compCategory == 0 || compCategory == 3 {
            let seg = (icon string, lbl string, mode int32) -> {
                let s = selectedView == mode
                let fg = s ? GalleryTheme.White : GalleryTheme.InkMuted
                return GalleryTheme.ClickBtn(
                    s ? GalleryTheme.Accent : Color.Transparent,
                    s ? GalleryTheme.Accent : GalleryTheme.HoverSurface,
                    () -> {
                        selectedView = mode
                        setToast("View mode: $mode")
                    },
                    iconRow(icon, 14, fg, lbl, 10, fg, s ? 700 : 500),
                    radius: 2,
                    height: 24,
                    padX: 10
                )
            }
            let dRed = rgb(239, 68, 68)
            let dTxt = rgb(248, 113, 113)
            cards.Add(
                card(
                    "Buttons, actions & identity",
                    List[Blob](){
                        Row{
                            BorderRadius: 6,
                            Padding: 3,
                            BackgroundColor: InputBg,
                            BorderWidth: 1,
                            BorderColor: GalleryTheme.BorderStrong,
                            seg(GalleryTheme.IconGridView, "Grid", 0),
                            seg(GalleryTheme.IconViewList, "List", 1),
                            seg(GalleryTheme.IconVerticalSplit, "Split", 2),
                        },
                        Row{
                            Gap: 6,
                            FlexWrap: FlexWrap.Wrap,
                            actBtn("Primary Action", true, () -> setToast("Clicked Primary Action")),
                            actBtn("Secondary", false, () -> setToast("Clicked Secondary Action")),
                            GalleryTheme.ClickBtn(
                                Color.Transparent,
                                GalleryTheme.AccentMuted,
                                () -> setToast("Clicked Outline Action"),
                                txt("Outline", 10, GalleryTheme.AccentStrong, 600),
                                border: GalleryTheme.Accent,
                                hoverBorder: GalleryTheme.AccentStrong,
                                focusColor: GalleryTheme.AccentStrong,
                                height: 24,
                                padX: 8
                            ),
                            GalleryTheme.ClickBtn(
                                rgba(64, 20, 20, 128),
                                rgba(97, 26, 26, 166),
                                () -> setToast("Clicked Destructive Action"),
                                txt("Destructive", 10, dTxt, 600),
                                border: dRed,
                                hoverBorder: dRed,
                                focusColor: dTxt,
                                height: 24,
                                padX: 8
                            ),
                        },
                        Row{
                            AlignItems: AlignItems.Center,
                            JustifyContent: JustifyContent.SpaceBetween,
                            Padding: 10,
                            BorderRadius: 6,
                            BackgroundColor: CardInnerBg,
                            BorderWidth: 1,
                            BorderColor: GalleryTheme.Border,
                            Row{
                                AlignItems: AlignItems.Center,
                                Gap: 10,
                                centerBox(36, 36, GalleryTheme.Accent, txt("AV", 12, GalleryTheme.White, 700), r: 18),
                                Column(){
                                    txt("Alex Vance", 11, GalleryTheme.Ink, 700),
                                    txt("@avantgarde", 9, GalleryTheme.InkSubtle)
                                },
                            },
                            GalleryTheme.ClickBtn(
                                isFollowing ? GalleryTheme.SurfaceRaised : GalleryTheme.Accent,
                                isFollowing ? GalleryTheme.HoverSurface : GalleryTheme.AccentStrong,
                                () -> {
                                    isFollowing = !isFollowing
                                    setToast(isFollowing ? "Now following Alex Vance" : "Unfollowed Alex Vance")
                                },
                                Row{
                                    Gap: 4,
                                    AlignItems: AlignItems.Center,
                                    txt(
                                        isFollowing ? "Following" : "Follow",
                                        10,
                                        isFollowing ? GalleryTheme.InkMuted : GalleryTheme.White,
                                        700
                                    ),
                                    Container{
                                        Display: isFollowing ? Display.Flex : Display.None,
                                        GalleryTheme.Icon(GalleryTheme.IconCheck, 13, GalleryTheme.InkMuted),
                                    },
                                },
                                border: isFollowing ? GalleryTheme.BorderStrong : GalleryTheme.AccentStrong,
                                height: 24,
                                padX: 10
                            ),
                        },
                    }
                )
            )
        }
        if compCategory == 0 || compCategory == 4 {
            cards.Add(card("Range, progress & feedback", buildFeedbackCard()))
        }
        let filters = List[Blob](){txt("Filter", 10, GalleryTheme.InkSubtle, 600)}
        for i in 0 ... Categories.Length {
            let cat = i
            filters.Add(
                GalleryTheme.ChoiceBtn(
                    Categories[cat],
                    compCategory == cat,
                    () -> {
                        compCategory = cat
                        Rebuild()
                    },
                    26,
                    10,
                    2,
                    11,
                    mutedInactive: true
                )
            )
        }
        let resetBtn = GalleryTheme.ClickBtn(
            GalleryTheme.SurfaceRaised,
            GalleryTheme.HoverSurface,
            () -> {
                compCategory = 0
                inputHandleText = "@goo_developer"
                searchFilterText = "Vulkan Pipeline"
                stepperCount = 4
                for i in 0 ... 3 {
                    setSwitch(i, SwitchSpecs[i].EndsWith("|1"))
                }
                checks[0] = true
                checks[1] = true
                selectedRadio = 1
                selectedView = 0
                sliderValue = 75.0
                progressValue = 68.0
                isFollowing = false
                showAlert = true
                accordionOpen = false
                setToast("Reset to defaults")
            },
            iconRow(
                GalleryTheme.IconRestart,
                15,
                GalleryTheme.InkMuted,
                "Reset defaults",
                10,
                GalleryTheme.InkMuted,
                gap: 5
            ),
            border: GalleryTheme.Border,
            height: 24,
            padX: 8
        )
        resetBtn.Accessibility = Accessibility{Name: "Reset defaults"}
        return Column{
            Width: pct(100),
            FlexGrow: 1,
            FlexShrink: 1,
            MinHeight: 0,
            MinWidth: 0,
            Gap: 10,
            betweenRow(Row{Gap: 6, AlignItems: AlignItems.Center, Children: filters}, resetBtn),
            Container{
                FlexGrow: 1,
                FlexShrink: 1,
                MinHeight: 0,
                BorderWidth: 1,
                BorderColor: GalleryTheme.Border,
                BorderRadius: 8,
                BackgroundColor: rgb(12, 14, 18),
                Padding: 14,
                OverflowY: Overflow.Scroll,
                OverflowX: Overflow.Hidden,
                ScrollbarY: Scrollbar{
                    Visibility: ScrollbarVisibility.Always,
                    Thickness: 8,
                    HitThickness: 18,
                    Inset: 4,
                    MinThumbLength: 28,
                    HideDelay: TimeSpan.FromMilliseconds(1000),
                    FadeDuration: TimeSpan.FromMilliseconds(250),
                    ReserveSpace: true,
                    Radius: 4,
                    TrackColor: rgba(26, 31, 51, 242),
                    TrackHoverColor: rgba(61, 77, 133, 230),
                    ThumbColor: GalleryTheme.AccentStrong,
                    ThumbHoverColor: rgb(199, 210, 254),
                },
                Row{Width: pct(100), FlexWrap: FlexWrap.Wrap, Gap: 12, AlignItems: AlignItems.Stretch, Children: cards},
            },
            Row{
                Width: pct(100),
                Height: 26,
                Padding: hEdges(12),
                BackgroundColor: rgba(15, 18, 23, 230),
                BorderRadius: 4,
                BorderWidth: 1,
                BorderColor: GalleryTheme.Border,
                AlignItems: AlignItems.Center,
                JustifyContent: JustifyContent.SpaceBetween,
                txt(
                    "Text input · switches · selection · stepper · range · progress · disclosure",
                    10,
                    GalleryTheme.InkMuted,
                    600
                ),
                txt(toastText, 10, GalleryTheme.AccentStrong, 700),
            },
        }
    }

    protected override func Build() Blob {
        let now = Environment.TickCount64
        let dt = float64(now - lastTrackedTick) / 1000.0
        if dt > 0.005 && dt < 0.25 {
            vel = Point{X: (puckPos.Value.X - lastTrackedPos.X) / dt, Y: (puckPos.Value.Y - lastTrackedPos.Y) / dt}
        } else if !puckPos.IsRunning && dragMode != 2 {
            vel = Point{}
        }
        lastTrackedPos = puckPos.Value
        lastTrackedTick = now
        return Showcase == 0
        ? GallerySpecimen(
            "Kinetic Physics & UI Dynamics",
            "Drag, fling with momentum, or tap anchors mid-flight; "
            + "tune spring profiles and slow-motion; interact with spring UI components.",
            buildPhysicsLab()
        )
        : GallerySpecimen(
            "UI Component Gallery",
            "Interactive design system controls: text fields, steppers, "
            + "animated switches, selection, sliders, progress, alerts, and disclosure.",
            buildComponentGallery()
        )
    }
}
