package GooGallery

import Goo
import System
import System.Collections.Generic
import System.Numerics

internal data struct Hero(Programs GalleryShaderPrograms?, Compact bool, Active bool) { }

class HeroCell : Cell[Hero] {
    shared {
        private let RestPoints[]Point = []Point{
            Point{X: 0.35, Y: 0.50},
            Point{X: 0.50, Y: 0.50},
            Point{X: 0.65, Y: 0.50},
            Point{X: 0.50, Y: 0.26},
            Point{X: 0.50, Y: 0.50},
            Point{X: 0.50, Y: 0.74},
            Point{X: 0.50, Y: 0.32},
            Point{X: 0.40, Y: 0.62},
            Point{X: 0.60, Y: 0.62},
            Point{X: 0.44, Y: 0.44},
            Point{X: 0.56, Y: 0.44},
            Point{X: 0.50, Y: 0.60},
        }
    }

    protected override func PropsChanged(previous Hero) {
        Programs = Props.Programs
        Compact = Props.Compact
        active = Props.Active
    }

    /// Gets or sets the compiled shader program suite.
    public var Programs GalleryShaderPrograms?
    /// Gets or sets whether the hero renders in compact layout.
    public var Compact bool

    private let hostHandle ElementHandle = ElementHandle{}
    private let positions[]Anim[Point] = [3]Anim[Point]
    private let prevPos[]Point = []Point{Point{X: 0.35, Y: 0.5}, Point{X: 0.50, Y: 0.5}, Point{X: 0.65, Y: 0.5}}
    private let velocities[]Point = [3]Point{}
    private var velocityTick int64 = Environment.TickCount64
    private var active bool
    private var layoutMode int32
    private var ptr Point = Point{X: 0.5, Y: 0.5}
    private var pressure float64
    private var pointerDown bool
    private var dragAnchor int32 = -1

    public init() {
        for i in 0 ... 3 {
            positions[i] = Animate(prevPos[i])
        }
    }

    private func restPos(i int32) Point -> RestPoints[Math.Clamp(layoutMode, 0, 3) * 3 + i]

    private func returnToFrame() {
        for i in 0 ... 3 {
            positions[i].To(restPos(i), GalleryGooSpringSpec)
        }
    }

    private func updatePointer(e PointerEvent) {
        ptr = GalleryTheme.PointerUv(hostHandle, e)
        pressure = pointerDown ? Math.Max(e.Pressure, 0.55) : e.Pressure
    }

    private func anchorAtPointer() int32 {
        let b = hostHandle.BorderBox
        if b.Width <= 0.0 || b.Height <= 0.0 {
            return -1
        }
        let r = Compact ? 46.0 : 64.0
        var hit = -1
        var best = Double.MaxValue
        for i in 0 ... 3 {
            let pt = positions[i].Value
            let dx = (pt.X - ptr.X) * b.Width
            let dy = (pt.Y - ptr.Y) * b.Height
            let d = dx * dx + dy * dy
            if d <= r * r && d < best {
                hit = i
                best = d
            }
        }
        return hit
    }

    private func pullMaterial() {
        if dragAnchor < 0 {
            return
        }
        let target = Point{X: Math.Clamp(ptr.X, 0.08, 0.92), Y: Math.Clamp(ptr.Y, 0.1, 0.9)}
        let orig = restPos(dragAnchor)
        for i in 0 ... 3 {
            let rest = restPos(i)
            let dest = i == dragAnchor ? target
            : Point{X: rest.X + (target.X - orig.X) * 0.15, Y: rest.Y + (target.Y - orig.Y) * 0.15}
            positions[i].To(dest, GalleryGooFollowSpec)
        }
    }

    private func releasePointer(e PointerEvent, update bool) {
        if !pointerDown {
            return
        }
        e.ReleaseCapture()
        if update {
            updatePointer(e)
        }
        pointerDown = false
        pressure = 0.0
        dragAnchor = -1
        returnToFrame()
    }

    protected override func Build() Blob {
        guard let programs = Programs else {
            return Container{
                Width: GalleryTheme.Full,
                Height: GalleryTheme.Full,
                BackgroundColor: GalleryTheme.Background,
            }
        }
        let tick = Environment.TickCount64
        if tick > velocityTick {
            let sec = Math.Clamp(float64(tick - velocityTick) / 1000.0, 1.0 / 240.0, 0.05)
            let s = 1.0 - Math.Exp(-sec * 12.0)
            for i in 0 ... 3 {
                let cur = positions[i].Value
                let run = positions[i].IsRunning
                let tx = run ? Math.Clamp((cur.X - prevPos[i].X) / sec, -3.0, 3.0) : 0.0
                let ty = run ? Math.Clamp((cur.Y - prevPos[i].Y) / sec, -3.0, 3.0) : 0.0
                velocities[i] = Point{
                    X: GalleryTheme.Lerp(velocities[i].X, tx, s),
                    Y: GalleryTheme.Lerp(velocities[i].Y, ty, s),
                }
                prevPos[i] = cur
            }
            velocityTick = tick
        }
        let fx = programs.Hero
        if active {
            fx.SetParameter(0, Vector4(0.0F, 960.0F, 540.0F, 1.0F))
            fx.SetParameter(1, Vector4(float32(ptr.X), float32(ptr.Y), float32(pressure), pointerDown ? 1.0F : 0.0F))
            for i in 0 ... 3 {
                let pt = positions[i].Value
                fx.SetParameter(2 + i, Vector4(float32(pt.X), float32(pt.Y), 0.135F, 1.0F))
            }
            fx.SetParameter(5, Vector4(float32(layoutMode), 0.0F, float32(dragAnchor), 0.0F))
            fx.SetParameter(
                6,
                Vector4(
                    float32(velocities[0].X),
                    float32(velocities[0].Y),
                    float32(velocities[1].X),
                    float32(velocities[1].Y)
                )
            )
            fx.SetParameter(7, Vector4(float32(velocities[2].X), float32(velocities[2].Y), 0.0F, 0.0F))
        }
        let letterSize = Compact ? 80.0 : 108.0
        let letter = (i int32, key string, ch string) -> {
            let pt = positions[i].Value
            return Container{
                Key: key,
                Position: PositionType.Absolute,
                Left: pct(pt.X * 100.0),
                Top: pct(pt.Y * 100.0),
                Width: letterSize,
                Height: letterSize,
                Transform: Transform{TranslateX: -letterSize * 0.5, TranslateY: -letterSize * 0.5},
                JustifyContent: JustifyContent.Center,
                AlignItems: AlignItems.Center,
                Text{
                    Content: ch,
                    FontSize: i == 0 ? letterSize * 0.70 : letterSize * 0.76,
                    FontWeight: 850,
                    LetterSpacing: -3,
                    Color: GalleryTheme.Ink,
                    TextAlign: TextAlign.Center,
                },
            }
        }
        let names = "Wordmark Stack Orbit Knot".Split(' ')
        let controls = List[Blob]()
        for i in 0 ... 4 {
            let idx = i
            controls.Add(
                GalleryTheme.GhostButton(
                    layoutMode == idx ? "• " + names[idx] : names[idx],
                    () -> {
                        layoutMode = idx
                        pointerDown = false
                        dragAnchor = -1
                        returnToFrame()
                        Rebuild()
                    }
                )
            )
        }
        return GallerySpecimen(
            "Goo Shape Memory",
            "Pull it apart. It remembers where it belongs.",
            Column{
                Width: GalleryTheme.Full,
                Height: GalleryTheme.Full,
                FlexGrow: 1,
                FlexShrink: 1,
                MinHeight: 0,
                Gap: 10,
                Container{
                    Key: "goo-memory-surface",
                    Handle: hostHandle,
                    Width: GalleryTheme.Full,
                    MinHeight: 0,
                    FlexGrow: 1,
                    FlexShrink: 1,
                    Position: PositionType.Relative,
                    BackgroundColor: rgb(9, 11, 16),
                    BorderRadius: 8,
                    BorderWidth: 1,
                    BorderColor: GalleryTheme.BorderStrong,
                    Shader: active ? fx : nil,
                    Focusable: true,
                    Cursor: pointerDown ? Cursor.Move : (anchorAtPointer() >= 0 ? Cursor.Pointer : Cursor.Default),
                    Accessibility: Accessibility{
                        Role: AccessibilityRole.Generic,
                        Name: "Goo has shape memory. Grab a letter and release to reform.",
                    },
                    OnPointerDown: (e PointerEvent) -> {
                        updatePointer(e)
                        let hit = anchorAtPointer()
                        if hit >= 0 {
                            e.Capture()
                            e.PreventDefault()
                            pointerDown = true
                            dragAnchor = hit
                            pullMaterial()
                        }
                    },
                    OnPointerMove: (e PointerEvent) -> {
                        updatePointer(e)
                        if pointerDown {
                            pullMaterial()
                        }
                    },
                    OnPointerUp: (e PointerEvent) -> releasePointer(e, true),
                    OnPointerCancel: (e PointerEvent) -> releasePointer(e, false),
                    Text{
                        Key: "goo-memory-heading",
                        Position: PositionType.Absolute,
                        Left: 18,
                        Top: 16,
                        Content: "GOO HAS SHAPE MEMORY",
                        FontSize: 11,
                        FontWeight: 750,
                        LetterSpacing: 1.5,
                        Color: GalleryTheme.InkMuted,
                    },
                    letter(0, "goo-letter-g", "G"),
                    letter(1, "goo-letter-o1", "o"),
                    letter(2, "goo-letter-o2", "o"),
                },
                Row{
                    Key: "goo-memory-controls",
                    Width: GalleryTheme.Full,
                    FlexWrap: FlexWrap.Wrap,
                    Gap: 8,
                    Children: controls,
                },
            }
        )
    }
}
