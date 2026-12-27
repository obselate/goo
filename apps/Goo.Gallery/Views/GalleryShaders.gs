package GooGallery

import Goo
import System
import System.Collections.Generic
import System.Numerics

internal data struct ShaderLab(Programs GalleryShaderPrograms?, Compact bool, Showcase int32, Active bool) { }

class ShaderLabCell : Cell[ShaderLab] {
    protected override func PropsChanged(previous ShaderLab) {
        Programs = Props.Programs
        Compact = Props.Compact
        setActiveState(Props.Active)
    }

    /// Gets or sets the compiled shader program suite.
    public var Programs GalleryShaderPrograms?
    /// Gets or sets whether shader animations are currently playing.
    public var Playing bool = true
    /// Gets or sets whether shader cards use compact single-column sizing.
    public var Compact bool
    /// Gets or sets whether this chapter owns live shader surfaces.
    public prop Active bool {
        get -> active
        set {
            if setActiveState(value) {
                Rebuild()
            }
        }
    }

    private let clock Anim[float64]
    private let RadialCanvas ElementHandle = ElementHandle{}
    private let DitherCanvas ElementHandle = ElementHandle{}
    private var active bool
    private var baseTime float64
    private var radialPt Point = Point{X: 0.5, Y: 0.5}
    private var radialPressure float64
    private var radialDown bool
    private var ditherPt Point = Point{X: 0.5, Y: 0.5}
    private var ditherDown bool
    private var ditherYaw float64 = 0.35
    private var ditherPitch float64
    private var ditherShape int32
    private var ditherLevels int32 = 4

    public init() {
        clock = Animate(0.0, updateClock)
    }

    private func startClock() {
        clock.To(baseTime + 1000000000.0, (_, _, _) -> GalleryClockSimulation(baseTime))
    }

    private func setActiveState(value bool) bool {
        if active == value {
            return false
        }
        active = value
        if active && Playing {
            startClock()
        } else if !active {
            baseTime = clock.Value
            clock.Snap(baseTime)
        }
        return true
    }

    private func updateClock(time float64) {
        if Active {
            if let programs = Programs {
                let sc = Props.Showcase
                if sc == 1 || sc == 2 {
                    writeFrame(
                        programs.Lab(sc),
                        time,
                        sc == 1 ? radialPt : ditherPt,
                        sc == 1 ? radialPressure : 0.0,
                        sc == 1 ? radialDown : ditherDown
                    )
                    return
                }
            }
        }
        Rebuild()
    }

    private func writeFrame(effect Shader, time float64, pt Point, pressure float64, down bool) {
        effect.SetParameter(0, Vector4(float32(time), 960.0F, 540.0F, Playing ? 1.0F : 0.0F))
        effect.SetParameter(
            1,
            Vector4(
                float32(Math.Clamp(pt.X, 0.0, 1.0)),
                float32(Math.Clamp(pt.Y, 0.0, 1.0)),
                float32(Math.Clamp(pressure, 0.0, 1.0)),
                down ? 1.0F : 0.0F
            )
        )
    }

    private func shaderCanvas(
        key string,
        handle ElementHandle,
        bg Color,
        effect Shader,
        onDown Action[PointerEvent],
        onMove Action[PointerEvent],
        onEnd Action[PointerEvent]
    ) Container -> Container{
        Key: key,
        Width: GalleryTheme.Full,
        AspectRatio: 16.0 / 9.0,
        Handle: handle,
        Position: PositionType.Relative,
        BackgroundColor: bg,
        Shader: Active ? effect : nil,
        Focusable: true,
        OnPointerDown: (e PointerEvent) -> {
            e.Capture()
            e.PreventDefault()
            onDown(e)
            Rebuild()
        },
        OnPointerMove: (e PointerEvent) -> {
            onMove(e)
            Rebuild()
        },
        OnPointerUp: onEnd,
        OnPointerCancel: onEnd,
    }

    protected override func Build() Blob {
        guard let programs = Programs else {
            return GallerySpecimen(
                "Shader Lab",
                "Shader programs are loading",
                Container{Width: GalleryTheme.Full, Height: 120, BackgroundColor: GalleryTheme.SurfaceRaised}
            )
        }
        let sc = Props.Showcase
        let time = Active ? clock.Value : baseTime
        let controls = List[Blob]()
        var name = "3D World"
        var hint = "W/S move; A/D strafe; drag to look; click to fire; R reload"
        var canvas Blob = Active
        ? Cell.Mount[World3D, World3DCell](World3D(programs.Lab(0), 1.0, 1.0, 0.35, true), "world-3d-live")
        : Container{Width: GalleryTheme.Full, AspectRatio: 16.0 / 9.0, BackgroundColor: GalleryTheme.SurfaceRaised}
        if sc == 1 {
            name = "Radial Light"
            hint = "Move the source with the pointer"
            let fx = programs.Lab(1)
            writeFrame(fx, time, radialPt, radialPressure, radialDown)
            fx.SetParameter(2, Vector4(0.45F, 0.9F, 2.0F, 0.0F))
            let upd = (e PointerEvent) -> {
                radialPt = GalleryTheme.PointerUv(RadialCanvas, e)
                radialPressure = e.Pressure
            }
            canvas = shaderCanvas(
                Active ? "radial-live" : "radial-idle",
                RadialCanvas,
                GalleryTheme.SurfaceRaised,
                fx,
                (e PointerEvent) -> {
                    radialDown = true
                    upd(e)
                },
                upd,
                (e PointerEvent) -> {
                    radialDown = false
                    radialPressure = 0.0
                    e.ReleaseCapture()
                    Rebuild()
                }
            )
            controls.Add(
                Container{
                    Key: "lab-play",
                    Width: GalleryTheme.Full,
                    GalleryTheme.GhostButton(
                        Playing ? "Pause ambient motion" : "Play ambient motion",
                        () -> {
                            Playing = !Playing
                            if Playing {
                                if Active {
                                    startClock()
                                }
                            } else {
                                baseTime = clock.Value
                                clock.Snap(baseTime)
                            }
                            Rebuild()
                        }
                    ),
                }
            )
        } else if sc == 2 {
            name = "Dither"
            hint = "Drag to orbit the selected form"
            let fx = programs.Lab(2)
            writeFrame(fx, time, ditherPt, 0.0, ditherDown)
            fx.SetParameter(
                2,
                Vector4(float32(ditherYaw), float32(ditherPitch), float32(ditherShape), float32(ditherLevels))
            )
            canvas = shaderCanvas(
                Active ? "dither-live" : "dither-idle",
                DitherCanvas,
                rgb(6, 8, 13),
                fx,
                (e PointerEvent) -> {
                    ditherDown = true
                    ditherPt = GalleryTheme.PointerUv(DitherCanvas, e)
                },
                (e PointerEvent) -> {
                    ditherPt = GalleryTheme.PointerUv(DitherCanvas, e)
                    if ditherDown {
                        ditherYaw += e.Delta.X * 0.008
                        ditherPitch = Math.Clamp(ditherPitch + e.Delta.Y * 0.006, -0.9, 0.9)
                    }
                },
                (e PointerEvent) -> {
                    ditherDown = false
                    e.ReleaseCapture()
                    Rebuild()
                }
            )
            let grp = (k string, h string, labels[]string, cur int32, onPick Action[int32]) -> {
                let btns = List[Blob]()
                for i in 0 ... labels.Length {
                    let idx = i
                    let b = GalleryTheme.ChoiceBtn(
                        labels[idx],
                        cur == idx,
                        () -> {
                            onPick(idx)
                            Rebuild()
                        },
                        34,
                        0,
                        6,
                        12,
                        mutedInactive: true
                    )
                    b.MinWidth = 72
                    b.FlexGrow = 1
                    btns.Add(b)
                }
                return Column{
                    Key: k,
                    MinWidth: 0,
                    FlexGrow: 1,
                    Gap: 7,
                    Text{Content: h, FontSize: 10, FontWeight: 700, LetterSpacing: 0.8, Color: GalleryTheme.InkMuted},
                    Row{Width: GalleryTheme.Full, Gap: 6, Children: btns},
                }
            }
            let lvls = []int32{2, 4, 8}
            controls.AddRange(
                []Blob{
                    grp(
                        "dither-shape-controls",
                        "SHAPE",
                        "Sphere Cube Pyramid".Split(' '),
                        ditherShape,
                        (i int32) -> {
                            ditherShape = i
                        }
                    ),
                    grp(
                        "dither-level-controls",
                        "DITHER LEVEL",
                        "2 4 8".Split(' '),
                        Array.IndexOf(lvls, ditherLevels),
                        (i int32) -> {
                            ditherLevels = lvls[i]
                        }
                    ),
                }
            )
        }
        let fullCtrls = Compact || sc == 2
        let body = List[Blob](){Container{
                Key: "lab-specimen",
                MinWidth: 0,
                MinHeight: 0,
                FlexGrow: 1,
                FlexShrink: 1,
                AlignItems: AlignItems.Center,
                JustifyContent: JustifyContent.Center,
                canvas,
            },
        }
        if controls.Count > 0 {
            body.Add(
                Container{
                    Key: "lab-controls",
                    Width: fullCtrls ? GalleryTheme.Full : Length.Px(260),
                    MinWidth: fullCtrls ? Length.Px(0) : Length.Px(260),
                    FlexShrink: 0,
                    FlexDirection: sc == 2 && !Compact ? FlexDirection.Row : FlexDirection.Column,
                    Gap: 12,
                    Children: controls,
                }
            )
        }
        return GallerySpecimen(
            name,
            hint,
            Container{
                Width: GalleryTheme.Full,
                FlexGrow: 1,
                FlexShrink: 1,
                MinHeight: 0,
                FlexDirection: fullCtrls ? FlexDirection.Column : FlexDirection.Row,
                Gap: 16,
                AlignItems: AlignItems.Center,
                Children: body,
            }
        )
    }
}
