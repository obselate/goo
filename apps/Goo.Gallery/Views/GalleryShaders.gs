package GooGallery

import Goo
import System
import System.Collections.Generic
import System.Numerics

internal sealed class ShaderLab : Component[ShaderLabCell], IEquatable[ShaderLab] {
    internal var Programs GalleryShaderPrograms?
    internal var Compact bool
    internal var Showcase int32
    internal var Active bool

    public func Equals(other ShaderLab?) bool ->
        other != nil && Object.Equals(Programs, other.Programs) && Compact == other.Compact
            && Showcase == other.Showcase && Active == other.Active

    public override func Equals(obj object?) bool -> Equals(obj as ShaderLab?)

    public override func GetHashCode() int32 -> HashCode.Combine(Programs, Compact, Showcase, Active)
}

class ShaderLabCell : Cell[ShaderLab] {
    protected override func PropsChanged(previous ShaderLab) {
        Programs = Props.Programs
        Compact = Props.Compact
        showcase = Props.Showcase
        setActiveState(Props.Active)
    }

    /// Gets or sets the compiled shader program suite.
    public var Programs GalleryShaderPrograms?
    /// Gets or sets whether shader animations are currently playing.
    public var Playing bool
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

    private func setActiveState(value bool) bool {
        if active == value {
            return false
        }
        active = value
        if active && Playing {
            clock.To(
                baseTime + 1000000000.0,
                (start float64, target float64, velocity float64) -> {
                    return GalleryClockSimulation(baseTime)
                }
            )
        } else if !active {
            baseTime = clock.Value
            clock.Set(baseTime)
        }
        return true
    }

    internal prop Showcase int32 {
        get -> showcase
        set {
            if showcase == value {
                return
            }
            showcase = value
            Rebuild()
        }
    }

    private let clock Anim[float64]
    private let RadialCanvas ElementHandle
    private let DitherCanvas ElementHandle
    private var active bool
    private var showcase int32
    private var baseTime float64
    private var radialPointerX float64
    private var radialPointerY float64
    private var radialPointerPressure float64
    private var radialPointerDown bool
    private var ditherPointerX float64
    private var ditherPointerY float64
    private var ditherPointerDown bool
    private var ditherDragging bool
    private var ditherYaw float64
    private var ditherPitch float64
    private var ditherShape int32
    private var ditherLevels int32
    private var fov float64
    private var contrast float64
    private var fog float64

    public init() {
        Programs = nil
        Playing = true
        showcase = 0
        Compact = false
        active = false
        clock = Animate(0.0, updateClock)
        RadialCanvas = ElementHandle{}
        DitherCanvas = ElementHandle{}
        baseTime = 0.0
        radialPointerX = 0.5
        radialPointerY = 0.5
        radialPointerPressure = 0.0
        radialPointerDown = false
        ditherPointerX = 0.5
        ditherPointerY = 0.5
        ditherPointerDown = false
        ditherDragging = false
        ditherYaw = 0.35
        ditherPitch = 0.0
        ditherShape = 0
        ditherLevels = 4
        fov = 1.0
        contrast = 1.0
        fog = 0.35
    }

    private func updateClock(time float64) {
        if Active {
            if let programs = Programs {
                if Showcase == 1 {
                    writeFrame(
                        programs.Lab(1),
                        time,
                        radialPointerX,
                        radialPointerY,
                        radialPointerPressure,
                        radialPointerDown
                    )
                    return
                }
                if Showcase == 2 {
                    writeFrame(programs.Lab(2), time, ditherPointerX, ditherPointerY, 0.0, ditherPointerDown)
                    return
                }
            }
        }
        Rebuild()
    }

    private func frameValue() float32 -> if Playing {
        1.0F
    } else {
        0.0F
    }

    private func writeFrame(
        effect Shader,
        time float64,
        pointerX float64,
        pointerY float64,
        pointerPressure float64,
        pointerDown bool
    ) {
        let down = if pointerDown {
            1.0F
        } else {
            0.0F
        }
        effect.SetParameter(0, Vector4(float32(time), 960.0F, 540.0F, frameValue()))
        effect.SetParameter(
            1,
            Vector4(
                float32(Math.Clamp(pointerX, 0.0, 1.0)),
                float32(Math.Clamp(pointerY, 0.0, 1.0)),
                float32(Math.Clamp(pointerPressure, 0.0, 1.0)),
                down
            )
        )
    }

    private func activeEffect(effect Shader) Shader? {
        if Active {
            return effect
        }
        return nil
    }

    private func buildRadial(programs GalleryShaderPrograms, time float64) Container {
        let effect = programs.Lab(1)
        writeFrame(effect, time, radialPointerX, radialPointerY, radialPointerPressure, radialPointerDown)
        effect.SetParameter(2, Vector4(0.45F, 0.9F, 2.0F, 0.0F))
        return Container{
            Key: if Active {
                "radial-live"
            } else {
                "radial-idle"
            },
            Width: Length.Percent(100),
            AspectRatio: 16.0 / 9.0,
            Handle: RadialCanvas,
            BackgroundColor: GalleryTheme.SurfaceRaised,
            Shader: activeEffect(effect),
            Focusable: true,
            OnPointerDown: func (e PointerEvent) {
                e.Capture()
                e.PreventDefault()
                radialPointerDown = true
                let bounds = RadialCanvas.BorderBox
                radialPointerX = Math.Clamp(e.Position.X / Math.Max(bounds.Width, 1.0), 0.0, 1.0)
                radialPointerY = Math.Clamp(e.Position.Y / Math.Max(bounds.Height, 1.0), 0.0, 1.0)
                radialPointerPressure = e.Pressure
                Rebuild()
            },
            OnPointerMove: func (e PointerEvent) {
                let bounds = RadialCanvas.BorderBox
                radialPointerX = Math.Clamp(e.Position.X / Math.Max(bounds.Width, 1.0), 0.0, 1.0)
                radialPointerY = Math.Clamp(e.Position.Y / Math.Max(bounds.Height, 1.0), 0.0, 1.0)
                radialPointerPressure = e.Pressure
                Rebuild()
            },
            OnPointerUp: func (e PointerEvent) {
                radialPointerDown = false
                radialPointerPressure = 0.0
                e.ReleaseCapture()
                Rebuild()
            },
            OnPointerCancel: func (e PointerEvent) {
                radialPointerDown = false
                radialPointerPressure = 0.0
                e.ReleaseCapture()
                Rebuild()
            },
        }
    }

    private func buildDither(programs GalleryShaderPrograms, time float64) Container {
        let effect = programs.Lab(2)
        writeFrame(effect, time, ditherPointerX, ditherPointerY, 0.0, ditherPointerDown)
        effect.SetParameter(
            2,
            Vector4(float32(ditherYaw), float32(ditherPitch), float32(ditherShape), float32(ditherLevels))
        )
        return Container{
            Key: if Active {
                "dither-live"
            } else {
                "dither-idle"
            },
            Width: Length.Percent(100),
            AspectRatio: 16.0 / 9.0,
            Handle: DitherCanvas,
            Position: PositionType.Relative,
            BackgroundColor: Color.Rgb(6, 8, 13),
            Shader: activeEffect(effect),
            Focusable: true,
            OnPointerDown: func (e PointerEvent) {
                e.Capture()
                e.PreventDefault()
                ditherDragging = true
                ditherPointerDown = true
                let bounds = DitherCanvas.BorderBox
                ditherPointerX = Math.Clamp(e.Position.X / Math.Max(bounds.Width, 1.0), 0.0, 1.0)
                ditherPointerY = Math.Clamp(e.Position.Y / Math.Max(bounds.Height, 1.0), 0.0, 1.0)
                Rebuild()
            },
            OnPointerMove: func (e PointerEvent) {
                let bounds = DitherCanvas.BorderBox
                ditherPointerX = Math.Clamp(e.Position.X / Math.Max(bounds.Width, 1.0), 0.0, 1.0)
                ditherPointerY = Math.Clamp(e.Position.Y / Math.Max(bounds.Height, 1.0), 0.0, 1.0)
                if ditherDragging {
                    ditherYaw = ditherYaw + e.Delta.X * 0.008
                    ditherPitch = Math.Clamp(ditherPitch + e.Delta.Y * 0.006, -0.9, 0.9)
                }
                Rebuild()
            },
            OnPointerUp: func (e PointerEvent) {
                ditherDragging = false
                ditherPointerDown = false
                e.ReleaseCapture()
                Rebuild()
            },
            OnPointerCancel: func (e PointerEvent) {
                ditherDragging = false
                ditherPointerDown = false
                e.ReleaseCapture()
                Rebuild()
            },
        }
    }

    private func ditherChoice(label string, selected bool, onClick Action) Button -> Button{
        Height: 34,
        MinWidth: 72,
        FlexGrow: 1.0,
        BackgroundColor: if selected {
            GalleryTheme.Accent
        } else {
            GalleryTheme.SurfaceRaised
        },
        BorderWidth: 1,
        BorderColor: if selected {
            GalleryTheme.AccentStrong
        } else {
            GalleryTheme.Border
        },
        BorderRadius: 6,
        Cursor: Cursor.Pointer,
        Focusable: true,
        AlignItems: AlignItems.Center,
        JustifyContent: JustifyContent.Center,
        TransitionDuration: TimeSpan.FromMilliseconds(100.0),
        HoverStyle: Style{
            BackgroundColor: if selected {
                GalleryTheme.Accent
            } else {
                GalleryTheme.Border
            },
            BorderColor: if selected {
                GalleryTheme.AccentStrong
            } else {
                GalleryTheme.BorderStrong
            },
        },
        FocusStyle: Style{OutlineWidth: 1, OutlineColor: GalleryTheme.AccentStrong},
        OnClick: onClick,
        Text{
            Content: label,
            FontSize: 12,
            FontWeight: if selected {
                700
            } else {
                600
            },
            Color: if selected {
                Color.Rgb(255, 255, 255)
            } else {
                GalleryTheme.InkMuted
            },
        },
    }

    private func ditherShapeControls() Container -> Container{
        Key: "dither-shape-controls",
        MinWidth: 0,
        FlexGrow: 1.0,
        FlexDirection: FlexDirection.Column,
        Gap: 7,
        Text{Content: "SHAPE", FontSize: 10, FontWeight: 700, LetterSpacing: 0.8, Color: GalleryTheme.InkMuted,},
        Container{
            Width: Length.Percent(100),
            FlexDirection: FlexDirection.Row,
            Gap: 6,
            ditherChoice(
                "Sphere",
                ditherShape == 0,
                func () {
                    ditherShape = 0
                    Rebuild()
                }
            ),
            ditherChoice(
                "Cube",
                ditherShape == 1,
                func () {
                    ditherShape = 1
                    Rebuild()
                }
            ),
            ditherChoice(
                "Pyramid",
                ditherShape == 2,
                func () {
                    ditherShape = 2
                    Rebuild()
                }
            ),
        },
    }

    private func ditherLevelControls() Container -> Container{
        Key: "dither-level-controls",
        MinWidth: 0,
        FlexGrow: 1.0,
        FlexDirection: FlexDirection.Column,
        Gap: 7,
        Text{Content: "DITHER LEVEL", FontSize: 10, FontWeight: 700, LetterSpacing: 0.8, Color: GalleryTheme.InkMuted,},
        Container{
            Width: Length.Percent(100),
            FlexDirection: FlexDirection.Row,
            Gap: 6,
            ditherChoice(
                "2",
                ditherLevels == 2,
                func () {
                    ditherLevels = 2
                    Rebuild()
                }
            ),
            ditherChoice(
                "4",
                ditherLevels == 4,
                func () {
                    ditherLevels = 4
                    Rebuild()
                }
            ),
            ditherChoice(
                "8",
                ditherLevels == 8,
                func () {
                    ditherLevels = 8
                    Rebuild()
                }
            ),
        },
    }

    private func selectedSpecimen(programs GalleryShaderPrograms, time float64, out name string, out hint string) Blob {
        if Showcase == 0 {
            name = "3D World"
            hint = "W/S move; A/D strafe; drag to look; click to fire; R reload"
            var wolf Blob = Container{
                Width: Length.Percent(100),
                AspectRatio: 16.0 / 9.0,
                BackgroundColor: GalleryTheme.SurfaceRaised,
            }
            if Active {
                wolf = World3D(){
                    Key = "world-3d-live",
                    Effect = programs.Lab(0),
                    Fov = fov,
                    Contrast = contrast,
                    Fog = fog,
                    Playing = true
                }
            }
            return wolf
        }
        if Showcase == 1 {
            name = "Radial Light"
            hint = "Move the source with the pointer"
            return buildRadial(programs, time)
        }
        name = "Dither"
        hint = "Drag to orbit the selected form"
        return buildDither(programs, time)
    }

    private func buildContent(programs GalleryShaderPrograms) Container {
        let time = if Active {
            clock.Value
        } else {
            baseTime
        }
        let controls = List[Blob]()
        if Showcase == 1 {
            controls.Add(
                Container{
                    Key: "lab-play",
                    Width: Length.Percent(100),
                    GalleryTheme.GhostButton(
                        if Playing {
                            "Pause ambient motion"
                        } else {
                            "Play ambient motion"
                        },
                        func () {
                            TogglePlaying()
                        }
                    ),
                }
            )
        } else if Showcase == 2 {
            controls.Add(ditherShapeControls())
            controls.Add(ditherLevelControls())
        }

        var name = ""
        var hint = ""
        let specimenCanvas = selectedSpecimen(programs, time, out name, out hint)
        let controlsWidth Length = 260
        let controlsMinWidth Length = 0
        let bodyChildren = List[Blob]()
        bodyChildren.Add(
            Container{
                Key: "lab-specimen",
                MinWidth: 0,
                MinHeight: 0,
                FlexGrow: 1.0,
                FlexShrink: 1.0,
                AlignItems: AlignItems.Center,
                JustifyContent: JustifyContent.Center,
                specimenCanvas,
            }
        )
        if controls.Count > 0 {
            bodyChildren.Add(
                Container{
                    Key: "lab-controls",
                    Width: if Compact || Showcase == 2 {
                        Length.Percent(100)
                    } else {
                        controlsWidth
                    },
                    MinWidth: if Compact || Showcase == 2 {
                        controlsMinWidth
                    } else {
                        controlsWidth
                    },
                    FlexShrink: 0.0,
                    FlexDirection: if Showcase == 2 && !Compact {
                        FlexDirection.Row
                    } else {
                        FlexDirection.Column
                    },
                    Gap: 12,
                    Children: controls,
                }
            )
        }

        let body = Container{
            Width: Length.Percent(100),
            FlexGrow: 1.0,
            FlexShrink: 1.0,
            MinHeight: 0,
            FlexDirection: if Compact || Showcase == 2 {
                FlexDirection.Column
            } else {
                FlexDirection.Row
            },
            Gap: 16,
            AlignItems: AlignItems.Center,
            Children: bodyChildren,
        }
        return GallerySpecimen(name, hint, body)
    }

    private func TogglePlaying() {
        if Playing {
            let pausedAt = clock.Value
            baseTime = pausedAt
            Playing = false
            clock.Set(pausedAt)
        } else {
            Playing = true
            if Active {
                clock.To(
                    baseTime + 1000000000.0,
                    (start float64, target float64, velocity float64) -> {
                        return GalleryClockSimulation(baseTime)
                    }
                )
            }
        }
        Rebuild()
    }

    protected override func Build() Blob {
        if let programs = Programs {
            return buildContent(programs)
        }
        return GallerySpecimen(
            "Shader Lab",
            "Shader programs are loading",
            Container{Width: Length.Percent(100), Height: 120, BackgroundColor: GalleryTheme.SurfaceRaised,}
        )
    }
}
